import type { AnswerAction } from "./AnswerAction";
import type { StopAction } from "./StopAction";

/**
 * `POST /api/action`, sent with the header `x-atelier-desk: 1`: a stop
 * or an answer.
 */
export type ActionRequest = ({ "action": "stop" } & StopAction) | ({ "action": "answer" } & AnswerAction);
