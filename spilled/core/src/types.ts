/** Who a request comes from. The same shape every Spilled package uses. */
export type Role = "owner" | "member";
export type Viewer = { accountId: string; role: Role } | null;
export type RequestContext = { viewer: Viewer; clientIp: string };
export type Service = {
  /** Answers the request, or null when the path belongs to someone else. */
  handle(request: Request, ctx: RequestContext): Promise<Response | null>;
  close(): Promise<void>;
};

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
