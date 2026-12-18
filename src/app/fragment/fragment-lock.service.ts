import { Injectable } from '@angular/core';
import { firstValueFrom, take } from 'rxjs';
import { RpcService } from '../mqtt/rpc.service';
import { AlertService } from '../alerts/alert.service';
import { RpcError } from '../mqtt/rpc.service';
import { HttpStatusCode } from '@angular/common/http';
import { alertText } from '../utilities/rpc-reason';

@Injectable({
    providedIn: 'root'
})
export class FragmentLockService {

    constructor(
        private rpcService: RpcService,
        private alertService: AlertService
    ) { }

    async lockFragmentForEdit(fragmentId: number): Promise<boolean> {
        try {
            console.log(`FragmentLockService: locking fragment ${fragmentId} for edit`);

            await firstValueFrom(
                this.rpcService.lockFragment$(fragmentId).pipe(take(1))
            );

            console.log(`FragmentLockService: locked fragment ${fragmentId} for edit`);
            return true;

        } catch (err: unknown) {
            if (err instanceof RpcError && err.status === HttpStatusCode.Conflict) {
                console.info(
                    `FragmentLockService: fragment ${fragmentId} is already locked by another session`
                );

                this.alertService.info(alertText(err));
                return false;
            }

            console.warn(
                `FragmentLockService: failed to lock fragment ${fragmentId} for edit`,
                err
            );

            this.alertService.error(alertText(err, 'Could not lock the fragment'));
            return false;
        }
    }

    async unlockFragment(fragmentId: number, reason = 'unlock', sessionCleanup = false): Promise<boolean> {
        try {
            console.log(`FragmentLockService: unlocking fragment ${fragmentId}: ${reason}`);

            await firstValueFrom(
                (sessionCleanup ? this.rpcService.unlockFragment$(fragmentId, true) :
                    this.rpcService.unlockFragment$(fragmentId)).pipe(take(1))
            );

            console.log(`FragmentLockService: unlocked fragment ${fragmentId}: ${reason}`);
            return true;

        } catch (err) {
            console.warn(
                `FragmentLockService: failed to unlock fragment ${fragmentId}: ${reason}`,
                err
            );

            return false;
        }
    }

    /** Run after active editors have stopped starting operations and released their locks. */
    async releaseSessionLocksForSignOut(): Promise<void> {
        const generation = this.rpcService.fragmentLockGeneration;
        await this.rpcService.settleFragmentLockOperations();
        for (const id of this.rpcService.sessionFragmentLockIds()) {
            if (generation !== this.rpcService.fragmentLockGeneration) {
                throw new Error('Authentication session changed during lock cleanup');
            }
            if (!await this.unlockFragment(id, 'sign out session cleanup', true)) {
                throw new Error(`Could not release fragment lock ${id}`);
            }
        }
        if (generation !== this.rpcService.fragmentLockGeneration || this.rpcService.sessionFragmentLockIds().length) {
            throw new Error('Session lock cleanup did not complete');
        }
    }

    async unlockFragmentAfterFailedEdit(fragmentId: number): Promise<void> {
        await this.unlockFragment(fragmentId, 'after failed edit');
    }
}