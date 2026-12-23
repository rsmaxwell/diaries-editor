import { catchError, defer, finalize, forkJoin, from, map, Observable, Subscriber, switchMap, tap, throwError } from "rxjs";
import { AdjacentFragment, AdjacentFragmentReply } from "../model/adjacent-fragment";
import { MqttService } from "./mqtt.service";
import { Buffer } from 'buffer';
import mqtt, { IClientPublishOptions, IPublishPacket } from "mqtt";
import { HttpStatusCode } from "@angular/common/http";
import { v4 as uuidv4 } from 'uuid';
import { Injectable, isDevMode, Optional } from "@angular/core";
import { ReauthService } from "../user/reauth/reauth.service";

import { Insert, Status } from "./status";
import { Page, UpdatePageRequest } from "../model/page";
import { Rectangle } from "../utilities/rectangle";
import { ReplyHandler } from "../utilities/replyHandler";
import { Constants } from "../utilities/constants";
import { AddMarqueeRequest, DeleteMarqueeRequest, Marquee, UpdateMarqueeRequest } from "../model/marquee";
import { ConfigService } from "../config/config.service";
import { Signin, SigninReply, SigninRequest } from "../model/signin";
import { Register, RegisterRequest } from "../model/register";
import { Diary, UpdateDiaryRequest } from "../model/diary";
import { RefreshTokenReply, RefreshTokenRequest } from "../model/refresh.token";
import { AddFragmentRequest, DeleteFragmentRequest, Fragment, LockFragmentRequest, NormaliseFragmentsRequest, UnlockFragmentRequest, UpdateFragmentRequest, UpdateImageReferenceRequest, UpdateImageLinkRequest, UpdateFragmentContentRequest } from "../model/fragment";
import { AddAnnualFragmentRequest, NormaliseAnnualFragmentsRequest } from "../model/annual-fragment-request";
import { AnnualPlacement } from "../model/annual-fragments";
import { AccessTokenService } from "../user/token/accessTokenService";
import { RefreshTokenService } from "../user/token/refreshTokenService";
import { FileListResponse } from "../model/FileListResponse";
import { UploadFileResponse } from "../model/UploadFileResponse";
import { Router } from "@angular/router";
import { BuildInfo } from "../model/build-info";
import { DeleteImageReply } from '../model/delete-image-reply';
import { SessionFragmentLocks } from '../fragment/session-fragment-locks';
import { Step13RpcDiagnostics } from './step13-rpc-diagnostics';
import { ChangePasswordReply, UpdateUserRequest, UserSummary } from '../model/user-admin';

/** A response belonging to an authentication session that has ended. */
export class StaleAuthenticationError extends Error {
    constructor() { super('Authentication session changed'); this.name = 'StaleAuthenticationError'; }
}

/**
 * A failed RPC. 0088-FEAT: `reason` is the reply's reason code; 0090-CHG: `inserts` are its typed
 * inserts (see utilities/rpc-reason.ts). For failures on this side `status` is undefined and
 * `reason` is 'Timeout' or a short description.
 */
/** 0091-DEF (N3): the largest file the Responder accepts for upload (its `fileSizeInvalid` limit, 20 MiB). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** 0091-DEF (N4): uploads of up to ~27 MB of base64 can take longer than the usual 5 s. */
export const UPLOAD_TIMEOUT_MS = 60_000;

export class RpcError extends Error {
    public readonly inserts: readonly Insert[];

    constructor(
        public readonly status: number | undefined,
        public readonly reason: string | undefined,
        public readonly payload?: Buffer,
        inserts?: readonly unknown[] | null
    ) {
        const list = Array.isArray(inserts) ? inserts.map(toInsert) : [];
        super(`Status ${status}: ${reason}${list.length ? ' [' + list.join(', ') + ']' : ''}`);
        this.name = 'RpcError';
        this.inserts = list;
    }
}

/** Tolerant reading of one insert: null or missing is '', any other non-scalar is its text. */
function toInsert(value: unknown): Insert {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    if (value === null || value === undefined) return '';
    return String(value);
}

@Injectable({ providedIn: 'root' })
export class RpcService {
    private static readonly FILE_LIST_RPC_TIMEOUT_MS = 30_000;

    private readonly reqTopic = 'request';
    private subscribedTopics = new Set<string>();
    private listenerAttached = false;
    private readonly step13RpcDiagnostics = isDevMode() ? new Step13RpcDiagnostics() : null;

    private readonly fragmentLocks = new SessionFragmentLocks();

    get fragmentLockGeneration(): number {
        return this.accessTokenService.authenticationGeneration;
    }

    sessionFragmentLockIds(): number[] {
        return this.fragmentLocks.ids(this.fragmentLockGeneration);
    }

    async settleFragmentLockOperations(): Promise<void> {
        await this.fragmentLocks.settle(this.fragmentLockGeneration);
    }

    private trackedFragmentRpc$(id: number, acquire: boolean,
        request: (generation: number) => Observable<number>): Observable<number> {
        return defer(() => {
            const generation = this.fragmentLockGeneration;
            const operation = this.fragmentLocks.begin(generation, id, acquire);
            return defer(() => request(generation)).pipe(
                tap(() => {
                    if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                    operation.acknowledge();
                }),
                catchError(err => {
                    // A transport error or server error may occur after the DB commit.
                    // Only explicit pre-commit rejections disprove this attempt.
                    if (acquire && err instanceof RpcError &&
                        (err.status === HttpStatusCode.Conflict || err.status === HttpStatusCode.BadRequest)) {
                        operation.reject();
                    }
                    return throwError(() => err);
                }),
                finalize(() => operation.finish())
            );
        });
    }

    // map of correlationIds to handlers
    private responseHandlers = new Map<string, {
        replyTopic: string,
        observer: Subscriber<any>,
        deserialize: (buf: Buffer) => any,
        timer: NodeJS.Timeout
    }>();

    constructor(
        private mqtt: MqttService,
        private configService: ConfigService,
        private accessTokenService: AccessTokenService,
        private refreshTokenService: RefreshTokenService,
        private router: Router,
        @Optional() private reauth?: ReauthService
    ) {
        this.ensureListener()
    }

    // Register a single global message listener once
    private ensureListener(): void {
        from(this.mqtt.getConnection()).subscribe({
            next: client => {
                if (this.listenerAttached) {
                    return;
                }

                client.on('message', this.rpcDispatcher.bind(this));
                this.listenerAttached = true;

                console.log(
                    `RpcService.ensureListener: ListenerCount after attaching dispatcher:`,
                    client.listenerCount('message')
                );
            },
            error: err => console.error("RpcService.ensureListener: Error:", err)
        });
    }

    // Dispatcher that routes based on correlationId
    private rpcDispatcher(topic: string, payload: Buffer, packet: any) {
        const props = packet.properties as mqtt.IClientPublishOptions['properties'];
        const corr = props?.correlationData?.toString();

        if (!corr || !this.responseHandlers.has(corr)) return;

        const handler = this.responseHandlers.get(corr)!;

        if (topic !== handler.replyTopic) return;

        clearTimeout(handler.timer);
        this.responseHandlers.delete(corr);



        let status: Status | null = null

        const statusRaw = props?.userProperties?.["status"];
        if (statusRaw) {
            const firstStatus = Array.isArray(statusRaw) ? statusRaw[0] : statusRaw;
            try {
                status = JSON.parse(firstStatus) as Status;
            } catch (e) {
                this.step13RpcDiagnostics?.captureStatusParseError(corr);
                handler.observer.error(
                    new RpcError(undefined, 'Failed to parse status JSON', payload)
                );
                return;
            }
        }

        this.step13RpcDiagnostics?.captureReply(corr, status, payload);
        console.log(`rpcDispatcher: received status:`, status);
        //      console.log(`rpcDispatcher: raw userProperties.status:`, props?.userProperties?.["status"]);

        if (!status || status.code !== HttpStatusCode.Ok) {
            handler.observer.error(
                new RpcError(status?.code, status?.reason, payload, status?.inserts)
            );
            return;
        }

        try {
            const value = handler.deserialize(payload);
            handler.observer.next(value);
            handler.observer.complete();
        } catch (e) {
            handler.observer.error(e);
        }
    }

    private rpcRequest<R>(
        client: mqtt.MqttClient,
        requestTopic: string,
        replyTopic: string,
        payload: unknown,
        accessToken: string | null,
        deserialize: (buf: Buffer) => R,
        timeout = 5000
    ): Observable<R> {

        console.log(`RpcService.rpcRequest`)
        // console.log(`RpcService.rpcRequest: accessToken: ${accessToken}`)

        return new Observable<R>(obs => {
            const corr = uuidv4();

            if (this.responseHandlers.has(corr)) {
                console.warn(`rpcRequest: Duplicate correlationId detected: ${corr}`);
                obs.error(new Error('Duplicate correlationId'));
                return;
            }

            const timer = setTimeout(() => {
                this.responseHandlers.delete(corr);
                this.step13RpcDiagnostics?.captureTimeout(corr);
                obs.error(new RpcError(undefined, 'Timeout'));
            }, timeout);

            // Register the response handler
            this.responseHandlers.set(corr, {
                replyTopic,
                observer: obs,
                deserialize,
                timer
            });

            this.step13RpcDiagnostics?.captureRequest(corr, payload);

            const publishRequest = () => {
                if (obs.closed) return;
                const publishPayload = JSON.stringify(payload);
                const properties: IPublishPacket['properties'] = {
                    responseTopic: replyTopic,
                    correlationData: Buffer.from(corr)
                };

                if (accessToken) {
                    properties.userProperties = { accessToken };
                }

                const publishOptions: IClientPublishOptions = {
                    qos: 0,
                    retain: false,
                    properties
                };

                console.log(`RpcService.rpcRequest: sending`, {
                    requestTopic,
                    function: (payload as any)?.function,
                    correlationId: corr,
                    replyTopic,
                    hasAccessToken: !!accessToken
                });

                client.publish(requestTopic, publishPayload, publishOptions, err => {
                    if (err) {
                        this.responseHandlers.delete(corr);
                        clearTimeout(timer);
                        this.step13RpcDiagnostics?.capturePublishError(corr, err.message);
                        console.error(`[rpcRequest] Publish failed: ${err.message}`);
                        obs.error(err);
                    } else {
                        console.log(`[rpcRequest] Publish succeeded`);
                    }
                });
            };

            // Subscribe to replyTopic only once
            if (!this.subscribedTopics.has(replyTopic)) {
                client.subscribe(replyTopic, { qos: 1 }, err => {
                    if (err) {
                        this.responseHandlers.delete(corr);
                        clearTimeout(timer);
                        return obs.error(err);
                    }
                    this.subscribedTopics.add(replyTopic);
                    publishRequest();
                });
            } else {
                publishRequest();
            }

            return () => {
                this.responseHandlers.delete(corr);
                clearTimeout(timer);
            };
        });
    }

    private refreshAccessToken$(generation: number): Observable<RefreshTokenReply> {
        console.log('RpcService.refreshAccessToken$: refreshing access token');

        return this.refreshToken$().pipe(
            tap(reply => {
                if (generation !== this.accessTokenService.authenticationGeneration) throw new StaleAuthenticationError();
                console.log('RpcService.refreshAccessToken$: received new access token');
                this.accessTokenService.setToken(reply.accessToken);
            })
        );
    }

    private redirectToSignin(): void {
        if (this.accessTokenService.deferSignOutAuthenticationFailure?.()) return;
        const returnUrl = this.router.url || '/';
        if (this.reauth) {
            // 0070-FEAT E3: sign in again in place; the editor and its draft stay open.
            if (this.reauth.inProgress) return;
            const identity = this.accessTokenService.endSessionForReauthentication();
            void this.reauth.signInAgain(identity, returnUrl);
            return;
        }
        this.accessTokenService.clearSession();
        this.router.navigate(['/signin'], { queryParams: { returnUrl } });
    }

    private authorisedRpcRequest<R>(
        client: mqtt.MqttClient,
        replyTopic: string,
        payload: unknown,
        deserialize: (buf: Buffer) => R,
        timeout = 5000
    ): Observable<R> {

        const generation = this.accessTokenService.authenticationGeneration;
        const isCurrent = () => generation === this.accessTokenService.authenticationGeneration;
        const sendWithCurrentAccessToken$ = () => {
            if (!isCurrent()) return throwError(() => new StaleAuthenticationError());
            const token = this.accessTokenService.getCurrentToken();

            if (!token) {
                return throwError(() => ({
                    status: HttpStatusCode.Unauthorized,
                    message: 'missing access token'
                }));
            }

            return this.rpcRequest<R>(
                client,
                Constants.reqTopic,
                replyTopic,
                payload,
                token,
                deserialize,
                timeout
            );
        };

        return sendWithCurrentAccessToken$().pipe(
            map(reply => {
                if (!isCurrent()) throw new StaleAuthenticationError();
                return reply;
            }),
            catchError(err => {
                if (!isCurrent()) return throwError(() => new StaleAuthenticationError());
                if (err?.status !== HttpStatusCode.Unauthorized) {
                    return throwError(() => err);
                }

                console.warn('RpcService: access token missing/rejected; refreshing and retrying once');

                // A failed refresh is an authentication failure. A successful
                // refresh followed by a business/transport error is not.
                return this.refreshAccessToken$(generation).pipe(
                    catchError(refreshErr => {
                        if (!isCurrent()) return throwError(() => new StaleAuthenticationError());
                        this.redirectToSignin();
                        return throwError(() => refreshErr);
                    }),
                    switchMap(() => sendWithCurrentAccessToken$().pipe(
                        map(reply => {
                            if (!isCurrent()) throw new StaleAuthenticationError();
                            return reply;
                        }),
                        catchError(retryErr => {
                            if (!isCurrent()) return throwError(() => new StaleAuthenticationError());
                            if (retryErr?.status === HttpStatusCode.Unauthorized) this.redirectToSignin();
                            return throwError(() => retryErr);
                        })
                    ))
                );
            })
        );
    }

    getResponderVersion$(): Observable<BuildInfo> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'getVersion' };
                const deserialize = ReplyHandler.getBufferAsObject as (buffer: Buffer) => BuildInfo;
                return this.rpcRequest<BuildInfo>(
                    client,
                    Constants.reqTopic,
                    replyTopic,
                    payload,
                    null,
                    deserialize
                );
            })
        );
    }

    /** 0084-DEF: the Responder replies with the new person's id as a bare number. */
    register$(register: Register): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
            // Note: no accessToken needed
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'register', args: new RegisterRequest(register) };
                const deserialize = ReplyHandler.getBufferAsNumber;
                return this.rpcRequest<number>(client, Constants.reqTopic, replyTopic, payload, null, deserialize);
            })
        );
    }

    signin$(signin: Signin): Observable<SigninReply> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
            // No need for the access token
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'signin', args: new SigninRequest(signin) };
                const deserialize = ReplyHandler.getBufferAsObject as (buffer: Buffer) => SigninReply;
                return this.rpcRequest<SigninReply>(client, Constants.reqTopic, replyTopic, payload, null, deserialize);
            })
        );
    }

    refreshToken$(): Observable<RefreshTokenReply> {
        return defer(() => {
            const generation = this.accessTokenService.authenticationGeneration;
            const refreshToken = this.refreshTokenService.getCurrentToken();
            const username = this.accessTokenService.username;
            if (!refreshToken) return throwError(() => new Error('Missing refresh token'));
            return forkJoin({
                cfg: this.configService.getConfig(),
                client: this.mqtt.getConnection()
            }).pipe(
                switchMap(({ cfg, client }) => {
                    if (generation !== this.accessTokenService.authenticationGeneration) {
                        return throwError(() => new StaleAuthenticationError());
                    }
                    const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                    const payload = { function: 'refreshToken', args: new RefreshTokenRequest(username ?? cfg.username, refreshToken) };
                    return this.rpcRequest<RefreshTokenReply>(client, Constants.reqTopic, replyTopic, payload, null,
                        ReplyHandler.getBufferAsObject<RefreshTokenReply>);
                }),
                map(reply => {
                    if (generation !== this.accessTokenService.authenticationGeneration) throw new StaleAuthenticationError();
                    return reply;
                })
            );
        });
    }

    /** 0086-FEAT: change the signed-in user's own password; the reply carries new tokens. */
    changePassword$(currentPassword: string, newPassword: string): Observable<ChangePasswordReply> {
        return from(this.mqtt.getConnection()).pipe(
            switchMap(client => this.authorisedRpcRequest<ChangePasswordReply>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'changePassword', args: { currentPassword, newPassword } },
                ReplyHandler.getBufferAsObject as (buffer: Buffer) => ChangePasswordReply
            ))
        );
    }

    /** 0086-FEAT: ADMIN only. */
    listUsers$(): Observable<UserSummary[]> {
        return from(this.mqtt.getConnection()).pipe(
            switchMap(client => this.authorisedRpcRequest<UserSummary[]>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'listUsers', args: {} },
                ReplyHandler.getBufferAsObject as (buffer: Buffer) => UserSummary[]
            ))
        );
    }

    /** 0085-FEAT: the previous or next dated fragment in date order (Responder getAdjacentFragment). */
    getAdjacentFragment$(id: number, direction: 'previous' | 'next'): Observable<AdjacentFragment | null> {
        return from(this.mqtt.getConnection()).pipe(
            switchMap(client => this.authorisedRpcRequest<AdjacentFragmentReply>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'getAdjacentFragment', args: { id, direction } },
                ReplyHandler.getBufferAsObject as (buffer: Buffer) => AdjacentFragmentReply
            )),
            map(reply => reply?.fragment ?? null)
        );
    }

    /** 0086-FEAT: ADMIN only; change another user's status and/or role. */
    updateUser$(request: UpdateUserRequest): Observable<UserSummary> {
        return from(this.mqtt.getConnection()).pipe(
            switchMap(client => this.authorisedRpcRequest<UserSummary>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'updateUser', args: { ...request } },
                ReplyHandler.getBufferAsObject as (buffer: Buffer) => UserSummary
            ))
        );
    }

    updateDiary$(diary: Diary): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'updateDiary', args: UpdateDiaryRequest.fromDiary(diary) };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    normaliseDiaries$(): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'normaliseDiaries' };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    normalisePages$(): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'normalisePages' };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    normaliseFragments$(year: number, month: number, day: number): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'normaliseFragments', args: new NormaliseFragmentsRequest(year, month, day) };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    updatePage$(page: Page): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'updatePage', args: UpdatePageRequest.fromPage(page) };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    addMarquee$(page: Page, fragmentId: number, rect: Rectangle, fragmentVersion?: number): Observable<Marquee> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = {
                    function: 'addMarquee',
                    args: new AddMarqueeRequest(page.id, fragmentId, rect, fragmentVersion)
                };
                const deserialize = ReplyHandler.getBufferAsObject<Marquee>;

                return this.authorisedRpcRequest<Marquee>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    /** Create an annual PREAMBLE/EPILOGUE Fragment without a Page or Marquee. */
    addAnnualFragment$(request: AddAnnualFragmentRequest): Observable<Fragment> {
        return forkJoin({ client: this.mqtt.getConnection() }).pipe(
            switchMap(({ client }) => this.authorisedRpcRequest<Fragment>(
                client, Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'addAnnualFragment', args: request },
                ReplyHandler.getBufferAsObject<Fragment>
            ))
        );
    }

    normaliseAnnualFragments$(year: number, placement: AnnualPlacement): Observable<number> {
        const args = new NormaliseAnnualFragmentsRequest(year, placement);
        return forkJoin({ client: this.mqtt.getConnection() }).pipe(
            switchMap(({ client }) => this.authorisedRpcRequest<number>(
                client, Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'normaliseFragments', args },
                ReplyHandler.getBufferAsNumber
            ))
        );
    }

    addFragment$(request: AddFragmentRequest): Observable<Fragment> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());

                const payload = {
                    function: 'addFragment',
                    args: request
                };

                const deserialize = ReplyHandler.getBufferAsObject<Fragment>;

                return this.authorisedRpcRequest<Fragment>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    /**
     * Ordinary Fragment edit. imageId is deliberately omitted so the responder
     * preserves any existing IMAGE reference.
     */
    updateFragment$(fragment: Fragment): Observable<number> {
        return this.trackedFragmentRpc$(fragment.id, false, generation => forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'updateFragment', args: UpdateFragmentRequest.fromFragment(fragment) };
                const deserialize = ReplyHandler.getBufferAsNumber
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        ));
    }

    /**
     * Deliberate Image-reference edit (any fragment, 0093-CHG). This is the only client update API that
     * emits imageId: positive values attach/replace; null explicitly clears.
     */
    updateImageReference$(fragment: Fragment, imageId: number | null): Observable<number> {
        const request = UpdateImageReferenceRequest.forFragment(fragment, imageId);

        return this.trackedFragmentRpc$(fragment.id, false, generation => forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'updateFragment', args: request };
                const deserialize = ReplyHandler.getBufferAsNumber;
                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        ));
    }

    deleteFragment$(id: number): Observable<number> {
        return this.trackedFragmentRpc$(id, false, generation => forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = {
                    function: 'deleteFragment',
                    args: new DeleteFragmentRequest(id)
                };
                const deserialize = ReplyHandler.getBufferAsNumber;

                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        ));
    }

    lockFragment$(id: number): Observable<number> {
        return this.trackedFragmentRpc$(id, true, generation => forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'lockFragment', args: LockFragmentRequest.fromId(id) };
                const deserialize = ReplyHandler.getBufferAsNumber

                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        ));
    }

    unlockFragment$(id: number, sessionCleanup = false): Observable<number> {
        return this.trackedFragmentRpc$(id, false, generation => forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'unlockFragment', args: UnlockFragmentRequest.fromId(id) };
                const deserialize = ReplyHandler.getBufferAsNumber

                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                ).pipe(catchError(err => {
                    // UnlockFragment returns 409 only when the lock is owned by
                    // a different user/session. Do not change that lock.
                    if (sessionCleanup && generation === this.fragmentLockGeneration &&
                        err instanceof RpcError && err.status === HttpStatusCode.Conflict) {
                        return from([id]);
                    }
                    return throwError(() => err);
                }));
            })
        ));
    }

    updateImageLink$(fragment: Fragment, intent: { set: string } | { clear: true }): Observable<number> {
        const request = new UpdateImageLinkRequest(fragment, intent);
        return this.trackedFragmentRpc$(fragment.id, false, generation => forkJoin({ cfg: this.configService.getConfig(), client: this.mqtt.getConnection() }).pipe(
            switchMap(({ client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                return this.authorisedRpcRequest<number>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'updateFragment', args: request },
                ReplyHandler.getBufferAsNumber
            );
            })
        ));
    }

    /** 0093-CHG: text plus Image and/or link changes in one updateFragment (one lock, one version). */
    updateFragmentContent$(
        fragment: Fragment,
        change: { imageId?: number | null; link?: { set: string } | { clear: true } }
    ): Observable<number> {
        const request = new UpdateFragmentContentRequest(fragment, change);
        return this.trackedFragmentRpc$(fragment.id, false, generation => forkJoin({ cfg: this.configService.getConfig(), client: this.mqtt.getConnection() }).pipe(
            switchMap(({ client }) => {
                if (generation !== this.fragmentLockGeneration) throw new StaleAuthenticationError();
                return this.authorisedRpcRequest<number>(
                client,
                Constants.replyTopic(this.mqtt.getClientId()),
                { function: 'updateFragment', args: request },
                ReplyHandler.getBufferAsNumber
            );
            })
        ));
    }

    updateMarquee$(marquee: Marquee): Observable<Marquee> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'updateMarquee', args: new UpdateMarqueeRequest(marquee) };
                const deserialize = ReplyHandler.getBufferAsObject<Marquee>;

                return this.authorisedRpcRequest<Marquee>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    deleteMarquee$(id: number, version?: number): Observable<number> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'deleteMarquee', args: new DeleteMarqueeRequest(id, version) };
                const deserialize = ReplyHandler.getBufferAsNumber

                return this.authorisedRpcRequest<number>(
                    client,
                    replyTopic,
                    payload,
                    deserialize
                );
            })
        );
    }

    listFiles$(subdir?: string): Observable<FileListResponse> {
        // args is {} for root, or { subdir: 'foo/bar' } for a subdir
        const args = subdir && subdir !== '/'
            ? { subdir: subdir.replace(/^\/+/, '') }
            : {};

        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ cfg, client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = { function: 'listFiles', args };
                const deserialize = ReplyHandler.getBufferAsObject as (buffer: Buffer) => FileListResponse;

                // Files metadata may live on NAS-backed storage and image metadata inspection
                // is intentionally more expensive than ordinary control RPCs. Keep the generic
                // five-second RPC deadline for control operations, but give catalogue listing a
                // deliberate longer budget.
                return this.authorisedRpcRequest<FileListResponse>(
                    client,
                    replyTopic,
                    payload,
                    deserialize,
                    RpcService.FILE_LIST_RPC_TIMEOUT_MS
                );
            })
        );
    }

    /** Delete a catalogued image; omitted subdir means the image root. */
    deleteImage$(name: string, subdir?: string): Observable<DeleteImageReply> {
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            switchMap(({ client }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = {
                    function: 'deleteImage',
                    args: { name, ...(subdir !== undefined ? { subdir } : {}) }
                };
                return this.authorisedRpcRequest<DeleteImageReply>(
                    client, replyTopic, payload, ReplyHandler.getBufferAsObject<DeleteImageReply>
                );
            })
        );
    }

    uploadFile$(file: File, subdir?: string): Observable<UploadFileResponse> {
        // 0091-DEF (N3): refuse a file that is too large before reading or sending it, with the
        // Responder's own reason, so the user is told at once (and the broker never sees it).
        if (file.size > MAX_UPLOAD_BYTES) {
            return throwError(() => new RpcError(HttpStatusCode.BadRequest, 'fileSizeInvalid', undefined,
                [MAX_UPLOAD_BYTES / (1024 * 1024)]));
        }
        return forkJoin({
            cfg: this.configService.getConfig(),
            client: this.mqtt.getConnection()
        }).pipe(
            // Read the file as bytes → base64 (no full string copies)
            switchMap(({ cfg, client }) =>
                from(file.arrayBuffer()).pipe(
                    map(buf => {
                        const b64 = Buffer.from(new Uint8Array(buf)).toString('base64');
                        return { cfg, client, b64 };
                    })
                )
            ),
            switchMap(({ cfg, client, b64 }) => {
                const replyTopic = Constants.replyTopic(this.mqtt.getClientId());
                const payload = {
                    function: 'uploadFile',
                    args: {
                        name: file.name,
                        ...(subdir !== undefined ? { subdir } : {}),
                        contentType: file.type || 'application/octet-stream',
                        size: file.size,
                        bytes: b64
                    }
                };
                const deserialize = ReplyHandler.getBufferAsObject as (buffer: Buffer) => UploadFileResponse;

                return this.authorisedRpcRequest<UploadFileResponse>(
                    client,
                    replyTopic,
                    payload,
                    deserialize,
                    UPLOAD_TIMEOUT_MS
                );
            })
        );
    }
}

