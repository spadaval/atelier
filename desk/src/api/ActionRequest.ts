import type { AnswerAction } from "./AnswerAction";
import type { AuthorizeAction } from "./AuthorizeAction";
import type { StopAction } from "./StopAction";

/**
 * `POST /api/action`, sent with the header `x-atelier-desk: 1`: a stop, a
 * go-ahead or an answer.
 */
export type ActionRequest = ({ "action": "stop" } & StopAction) | ({ "action": "authorize" } & AuthorizeAction) | ({ "action": "answer" } & AnswerAction);
