// Markdown imported as text (`with { type: "text" }`): Bun embeds it in the compiled executable.
declare module "*.md" {
  const text: string
  export default text
}
