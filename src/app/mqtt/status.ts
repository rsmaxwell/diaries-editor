
/**
 * The status of an RPC reply (0088-FEAT, mqtt-rpc 0.0.12): an HTTP-style code, a reason code and
 * its values. Readers treat a missing values array as empty and a missing reason by the code alone.
 * `message` is the status text of mqtt-rpc 0.0.11 and earlier.
 */
export interface Status {
    code: number
    reason?: string
    values?: string[]
    message?: string
};
