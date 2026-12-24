import { SessionFragmentLocks } from './session-fragment-locks';

describe('SessionFragmentLocks', () => {
    let locks: SessionFragmentLocks;
    beforeEach(() => { locks = new SessionFragmentLocks(); });

    it('retains an acknowledged lock across a failed release and removes it on retry', () => {
        const acquire = locks.begin(1, 17, true);
        acquire.acknowledge(); acquire.finish();
        locks.begin(1, 17, false).finish();
        expect(locks.ids(1)).toEqual([17]);
        const release = locks.begin(1, 17, false);
        release.acknowledge(); release.finish();
        expect(locks.ids(1)).toEqual([]);
    });

    it('retains an unacknowledged acquisition for cleanup', () => {
        locks.begin(1, 17, true).finish();
        expect(locks.ids(1)).toEqual([17]);
        const release = locks.begin(1, 17, false);
        release.acknowledge(); release.finish();
        expect(locks.ids(1)).toEqual([]);
    });

    it('ignores old acknowledgements after a generation change', () => {
        const old = locks.begin(1, 17, true);
        const current = locks.begin(2, 18, true);
        current.acknowledge(); current.finish();
        old.acknowledge(); old.finish();
        expect(locks.ids(2)).toEqual([18]);
    });

    it('waits for an outstanding RPC before returning from settlement', async () => {
        const operation = locks.begin(1, 17, true);
        let settled = false;
        const completion = locks.settle(1).then(() => { settled = true; });
        await Promise.resolve();
        expect(settled).toBe(false);
        operation.acknowledge(); operation.finish();
        await completion;
        expect(locks.ids(1)).toEqual([17]);
    });
    it('forgets an explicitly rejected acquisition', () => {
        const attempt = locks.begin(1, 17, true);
        attempt.reject(); attempt.finish();
        expect(locks.ids(1)).toEqual([]);
    });

    it('retains an earlier uncertain acquisition when a later attempt is rejected', () => {
        locks.begin(1, 17, true).finish();
        const retry = locks.begin(1, 17, true);
        retry.reject(); retry.finish();
        expect(locks.ids(1)).toEqual([17]);
    });

    it('does not forget an acknowledged lock when another attempt is rejected', () => {
        const acquired = locks.begin(1, 17, true);
        acquired.acknowledge(); acquired.finish();
        const retry = locks.begin(1, 17, true);
        retry.reject(); retry.finish();
        expect(locks.ids(1)).toEqual([17]);
    });
});
