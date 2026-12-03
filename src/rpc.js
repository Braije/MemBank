export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;

export class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RpcError";
    this.code = code;
  }
}

export function success(id, result) {
  return { jsonrpc: "2.0", id, result };
}

export function failure(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
