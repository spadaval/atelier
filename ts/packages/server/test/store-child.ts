// Run by restore.test.ts as a process of its own, to be killed: opens the
// store in the directory it is given, records a reply on a card, says so
// once the write has returned, and stays until the kill.
import { createCard, replyToCard } from "../src/cards.ts"
import { Store } from "../src/store.ts"

const [data, reply_id, text] = process.argv.slice(2) as [string, string, string]
const store = Store.open(data)
const { card } = createCard(store, { kind: "decide", subject: "Ship it?", project: { name: "kiln" } })
replyToCard(store, card.id, { reply_id, text })
console.log(`recorded ${card.id}`)
setInterval(() => {}, 60_000)
