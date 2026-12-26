/**
 * One side of a disagreement: a thread, with the model its review
 * records or T3 Code gives for it.
 */
export type Side = { identity: string,
/**
 * From the review's `model`, else from T3 Code where it knows the
 * thread; `null` when neither does.
 */
model: string | null,
/**
 * The provider T3 Code gives for the thread, where it knows it.
 */
provider: string | null, link: string | null, };
