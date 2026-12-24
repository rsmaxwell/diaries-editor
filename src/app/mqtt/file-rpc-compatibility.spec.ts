import { firstValueFrom, of } from 'rxjs';
import { Buffer } from 'buffer';
import { MAX_UPLOAD_BYTES, RpcError, RpcService, UPLOAD_TIMEOUT_MS } from './rpc.service';
import { alertText } from '../utilities/rpc-reason';
import { ReplyHandler } from '../utilities/replyHandler';
import { fileRpcBaseline } from '../testing/file-rpc-baseline.fixture';
import { deleteImageRpcContract } from '../testing/delete-image-rpc.fixture';

describe('File RPC captured compatibility', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let service: RpcService;
  let client: any;
  let received: (topic: string, payload: Buffer, packet: unknown) => void;
  let reply: any;
  let addFields: boolean;
  let outgoing: any;
  let outgoingTopic: string;
  let outgoingOptions: any;

  function baseline(id: string): any {
    return structuredClone(fileRpcBaseline.find(c => c.caseId === id));
  }

  beforeEach(async () => {
    addFields = false;
    client = {
      on: (_event: string, callback: typeof received) => { received = callback; },
      listenerCount: () => 1,
      subscribe: (_topic: string, _options: unknown, callback: (error?: Error) => void) => callback(),
      publish: (_topic: string, payload: string, options: any, callback: (error?: Error) => void) => {
        outgoingTopic = _topic;
        outgoingOptions = options;
        outgoing = JSON.parse(payload);
        const body = structuredClone(reply.payload);
        if (addFields && body && typeof body === 'object') {
          body.imageId = 101;
          body.image = { id: 101, relativePath: 'plain.png', caption: '', altText: '' };
          if (body.items) body.items.forEach((item: any) => { item.imageId = item.dir ? null : 101; });
        }
        callback();
        queueMicrotask(() => received(options.properties.responseTopic, Buffer.from(JSON.stringify(body)), {
          properties: {
            correlationData: options.properties.correlationData,
            userProperties: { status: JSON.stringify(reply.status) }
          }
        }));
      }
    };
    service = new RpcService(
      { getConnection: () => Promise.resolve(client), getClientId: () => 'fixture-client' } as any,
      { getConfig: () => Promise.resolve({ baseUrl: 'http://localhost/diaries/' }) } as any,
      { getCurrentToken: () => 'synthetic-client-token' } as any,
      {} as any,
      {} as any
    );
    await Promise.resolve();
  });

  for (const generic of [false, true]) {
    it(`reads the catalogue upload response including explicit nulls (generic=${generic})`, async () => {
      // Use any captured successful upload as the stable five-field compatibility baseline.
      reply = structuredClone(fileRpcBaseline.find(c => c.function === 'uploadFile' && c.status.code === 200));
      const image = generic ? null : {
        id: 101, version: 0, relativePath: reply.payload.name, mimeType: 'image/png',
        originalFilename: reply.payload.name, width: 16, height: 12, checksum: 'ab'.repeat(32), caption: '', altText: ''
      };
      reply.payload.imageId = image?.id ?? null;
      reply.payload.image = image;
      const value = await firstValueFrom(service.uploadFile$(new File(['synthetic'], 'plain.png')));
      expect(value).toEqual(reply.payload);
      expect(Object.hasOwn(value, 'imageId')).toBe(true);
      expect(Object.hasOwn(value, 'image')).toBe(true);
      expect(value.image).toEqual(image);
      expect(value.imageId).toBe(image?.id ?? null);
    });
  }

  for (const additions of [false, true]) {
    it(`reads the captured upload response through uploadFile$ (additions=${additions})`, async () => {
      reply = baseline('upload-image-root'); addFields = additions;
      const value: any = await firstValueFrom(service.uploadFile$(new File(['synthetic'], 'plain.png', { type: 'image/png' })));
      expect(outgoing.function).toBe('uploadFile');
      expect(Object.hasOwn(outgoing.args, 'subdir')).toBe(false);
      expect(value.name).toBe(reply.payload.name);
      expect(value.size).toBe(reply.payload.size);
      expect(value.url).toBe(reply.payload.url);
      expect(Object.hasOwn(value, 'mtime')).toBe(false);
      if (additions) expect(value.imageId).toBe(101);
    });

    it(`reads captured directory and image entries through listFiles$ (additions=${additions})`, async () => {
      reply = baseline('list-populated-root'); addFields = additions;
      const value = await firstValueFrom(service.listFiles$());
      expect(outgoing).toEqual({ function: 'listFiles', args: {} });
      expect(value.subdir).toBe('');
      expect(value.items.map(i => i.name)).toEqual(['alpha', 'empty', 'zeta', 'dated.jpg', 'plain.png']);
      expect(Object.hasOwn(value.items[0], 'url')).toBe(false);
      expect(Object.hasOwn(value.items[4], 'dateTaken')).toBe(false);
      expect(value.items[3].dateTaken).toBe(1577934245000);
    });
  }

  it('sends the diary upload directory without URL encoding or enabling overwrite', async () => {
    reply = baseline('upload-image-root');
    const file = new File(['synthetic'], 'plain.png', { type: 'image/png' });
    await firstValueFrom(service.uploadFile$(file, 'Diary with spaces/images'));

    expect(outgoing).toEqual({
      function: 'uploadFile',
      args: {
        name: 'plain.png', subdir: 'Diary with spaces/images',
        contentType: 'image/png', size: file.size,
        bytes: Buffer.from('synthetic').toString('base64')
      }
    });
  });

  // 0091-DEF (N3, N4)
  it('refuses a file over the upload limit before reading or sending it', async () => {
    const arrayBuffer = vi.fn().mockName('arrayBuffer');
    const big = { name: 'big.png', type: 'image/png', size: MAX_UPLOAD_BYTES + 1, arrayBuffer } as unknown as File;
    outgoing = undefined;

    let error: any;
    try {
      await firstValueFrom(service.uploadFile$(big, 'Diary/images'));
    } catch (e) {
      error = e;
    }

    expect(error instanceof RpcError).toBe(true);
    expect(error.status).toBe(400);
    expect(error.reason).toBe('fileSizeInvalid');
    expect(error.inserts).toEqual([20]);
    expect(alertText(error, 'Could not upload the image')).toContain('The file must be smaller than 20 MB.');
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(outgoing).toBeUndefined();
  });

  it('sends a file exactly at the upload limit', () => {
    expect(MAX_UPLOAD_BYTES).toBe(20 * 1024 * 1024);
    const atLimit = { name: 'max.png', type: 'image/png', size: MAX_UPLOAD_BYTES,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) } as unknown as File;
    const send = vi.spyOn(service as any, 'authorisedRpcRequest').mockReturnValue(of({}));
    return firstValueFrom(service.uploadFile$(atLimit)).then(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it('gives an upload 60 seconds to reply', async () => {
    expect(UPLOAD_TIMEOUT_MS).toBe(60000);
    reply = baseline('upload-image-root');
    const request = vi.spyOn(service as any, 'rpcRequest');
    await firstValueFrom(service.uploadFile$(new File(['synthetic'], 'plain.png', { type: 'image/png' })));
    expect(vi.mocked(request).mock.lastCall![6]).toBe(60000);
  });

  it('preserves the nested listing URL and request path', async () => {
    reply = baseline('list-populated-nested');
    const value = await firstValueFrom(service.listFiles$('/alpha/nested space'));
    expect(outgoing.args).toEqual({ subdir: 'alpha/nested space' });
    expect(value.items[0].url).toBe('/files/alpha/nested%20space/image%20space.png');
  });

  it('deserializes every successful captured body with additive fields', () => {
    for (const capture of fileRpcBaseline.filter(c => c.status.code === 200)) {
      const value: any = ReplyHandler.getBufferAsObject(Buffer.from(JSON.stringify({ ...capture.payload as object, futureField: true })));
      expect(value, capture.caseId).toEqual(expect.objectContaining(capture.payload as object));
    }
  });

  it('routes every captured error via the MQTT status property without deserializing its payload', () => {
    for (const capture of fileRpcBaseline.filter(c => c.status.code !== 200)) {
      const error = vi.fn().mockName('error');
      const deserialize = vi.fn().mockName('deserialize');
      const payload = Buffer.from(JSON.stringify(capture.payload));
      const timer = setTimeout(() => expect.fail('unhandled reply'), 1000);
      (service as any).responseHandlers.set('correlation', {
        replyTopic: 'test/reply', observer: { error }, deserialize, timer
      });
      received('test/reply', payload, { properties: {
        correlationData: Buffer.from('correlation'), userProperties: { status: [JSON.stringify(capture.status)] }
      } });
      const actual = vi.mocked(error).mock.lastCall![0] as RpcError;
      expect(actual.status, capture.caseId).toBe(capture.status.code);
      expect(actual.payload).toBe(payload);
      expect(deserialize).not.toHaveBeenCalled();
    }
  });

  it('ignores replies with the wrong topic or correlation ID', () => {
    const next = vi.fn().mockName('next');
    const timer = setTimeout(() => expect.fail('reply not consumed'), 1000);
    (service as any).responseHandlers.set('expected', {
      replyTopic: 'expected/reply', observer: { next, complete: () => {} },
      deserialize: ReplyHandler.getBufferAsObject, timer
    });
    const packet = { properties: { correlationData: Buffer.from('expected'), userProperties: { status: '{"code":200,"message":"ok"}' } } };
    received('wrong/reply', Buffer.from('{}'), packet);
    received('expected/reply', Buffer.from('{}'), { properties: { ...packet.properties, correlationData: Buffer.from('wrong') } });
    expect(next).not.toHaveBeenCalled();
    received('expected/reply', Buffer.from('{}'), packet);
    expect(next).toHaveBeenCalledExactlyOnceWith({});
  });

  for (const subdir of [undefined, '', 'Diary with spaces/images']) {
    it(`deletes through the public wrapper with an unencoded path (${subdir})`, async () => {
      reply = structuredClone(deleteImageRpcContract[0]);
      const result = await firstValueFrom(service.deleteImage$('image space.png', subdir));
      expect(result).toEqual(reply.payload);
      expect(outgoing).toEqual({ function: 'deleteImage', args: {
        name: 'image space.png', ...(subdir !== undefined ? { subdir } : {})
      } });
      expect(outgoingTopic).toBe('diaries/rpc/request');
      expect(outgoingOptions.qos).toBe(0);
      expect(outgoingOptions.retain).toBe(false);
      expect(outgoingOptions.properties.responseTopic).toBe('diaries/rpc/fixture-client/response');
      expect(outgoingOptions.properties.correlationData.length).toBeGreaterThan(0);
      expect(outgoingOptions.properties.userProperties.accessToken).toBe('synthetic-client-token');
      expect((service as any).responseHandlers.size).toBe(0);
    });
  }

  for (const code of [400, 404, 409, 500]) {
    it(`preserves deletion status ${code} without retrying`, async () => {
      reply = deleteImageRpcContract.find(c => c.status.code === code);
      const publish = vi.spyOn(client, 'publish');
      await expect(firstValueFrom(service.deleteImage$('image.png'))).rejects.toEqual(
        expect.objectContaining({ status: code, payload: Buffer.from(JSON.stringify(reply.payload)) })
      );
      expect(publish).toHaveBeenCalledTimes(1);
      expect((service as any).responseHandlers.size).toBe(0);
    });
  }

  it('uses shared refresh handling to retry a rejected deletion with the new token', async () => {
    reply = deleteImageRpcContract.find(c => c.status.code === 401);
    let currentToken = 'expired-token';
    (service as any).accessTokenService = {
      getCurrentToken: () => currentToken,
      setToken: (value: string) => { currentToken = value; }
    };
    const refresh = vi.spyOn(service, 'refreshToken$').mockImplementation(() => {
      reply = deleteImageRpcContract[0];
      return of({ accessToken: 'refreshed-token' } as any);
    });
    const publish = vi.spyOn(client, 'publish');
    expect(await firstValueFrom(service.deleteImage$('image.png'))).toEqual({
      id: 85, relativePath: 'diary-1830/images/img2221.jpg', deleted: true
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(outgoingOptions.properties.userProperties.accessToken).toBe('refreshed-token');
  });

  it('allows NAS-backed listFiles RPCs up to thirty seconds before timing out', async () => {
    const publish = vi.spyOn(client, 'publish').mockImplementation(() => {});
    const error = vi.fn().mockName('error');
    service.listFiles$('diary/images').subscribe({ error });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(24999);
    expect(error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: 'Timeout' }));
    expect(publish).toHaveBeenCalledTimes(1);
    expect((service as any).responseHandlers.size).toBe(0);
  });

  it('keeps the standard five-second timeout and clears an unanswered deletion', async () => {
    const publish = vi.spyOn(client, 'publish').mockImplementation(() => {});
    const error = vi.fn().mockName('error');
    service.deleteImage$('image.png').subscribe({ error });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(4999);
    expect(error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: 'Timeout' }));
    expect(publish).toHaveBeenCalledTimes(1);
    expect((service as any).responseHandlers.size).toBe(0);
  });

  for (const fixture of deleteImageRpcContract) {
    it(`supports the synthetic deleteImage contract via shared transport (${fixture.caseId})`, async () => {
      reply = fixture;
      const deserialize = vi.fn().mockName('deserialize').mockImplementation(ReplyHandler.getBufferAsObject);
      const token = fixture.auth === 'missing' ? undefined : `synthetic-${fixture.auth}-token`;
      const request = firstValueFrom((service as any).rpcRequest(
        client, 'diaries/rpc/request', 'test/delete-image/reply', fixture.request,
        token, deserialize));

      if (fixture.status.code === 200) {
        expect(await request).toEqual(fixture.payload);
        expect(deserialize).toHaveBeenCalledTimes(1);
      } else {
        try {
          await request;
          expect.fail('Expected RpcError');
        } catch (error) {
          expect(error instanceof RpcError).toBe(true);
          expect((error as RpcError).status).toBe(fixture.status.code);
          expect((error as RpcError).payload).toEqual(Buffer.from(JSON.stringify(fixture.payload)));
          expect(deserialize).not.toHaveBeenCalled();
        }
      }
      expect(outgoingTopic).toBe('diaries/rpc/request');
      expect(outgoing).toEqual(fixture.request);
      expect(outgoingOptions.qos).toBe(0);
      expect(outgoingOptions.retain).toBe(false);
      expect(outgoingOptions.properties.responseTopic).toBe('test/delete-image/reply');
      expect(outgoingOptions.properties.correlationData.length).toBeGreaterThan(0);
      expect(outgoingOptions.properties.userProperties?.accessToken).toBe(token);
      expect((service as any).responseHandlers.size).toBe(0);
    });
  }

  for (const caseId of ['delete-generic-existing', 'delete-generic-missing']) {
    it(`preserves DeleteFile transport compatibility (${caseId})`, async () => {
      reply = baseline(caseId);
      // The current client has no public DeleteFile method; exercise its shared MQTT transport.
      const request = { function: 'deleteFile', args: { name: 'generic.bin', subdir: '' } };
      const value = await firstValueFrom((service as any).rpcRequest(
        client, 'diaries/rpc/request', 'test/delete/reply', request,
        'synthetic-client-token', ReplyHandler.getBufferAsObject));
      expect(outgoing).toEqual(request);
      expect(value).toEqual(reply.payload);
    });
  }

  it('delivers a catalogue DeleteFile conflict as RpcError and clears the request', async () => {
    reply = { status: { code: 409, reason: 'pathProtected', inserts: ['protected.png'] }, payload: null };
    const deserialize = vi.fn().mockName('deserialize');
    try {
      await firstValueFrom((service as any).rpcRequest(
        client, 'diaries/rpc/request', 'test/delete/reply',
        { function: 'deleteFile', args: { name: 'protected.png' } },
        'synthetic-client-token', deserialize));
      expect.fail('Expected a catalogue conflict');
    } catch (error) {
      expect(error instanceof RpcError).toBe(true);
      expect((error as RpcError).status).toBe(409);
      expect(deserialize).not.toHaveBeenCalled();
      expect((service as any).responseHandlers.size).toBe(0);
    }
  });
});
