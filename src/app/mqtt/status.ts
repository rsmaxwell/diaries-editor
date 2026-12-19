
/** One insert of a reason: a JSON scalar (0090-CHG). */
export type Insert = string | number | boolean;

/**
 * The status of an RPC reply (0088-FEAT; typed inserts 0090-CHG, mqtt-rpc 0.0.13): an HTTP-style
 * code, a reason code and its inserts. Readers treat a missing inserts array as empty and a missing
 * reason by the code alone.
 */
export interface Status {
    code: number
    reason?: string
    inserts?: Insert[]
};
