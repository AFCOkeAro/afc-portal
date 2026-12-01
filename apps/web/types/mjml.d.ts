declare module 'mjml' {
  interface MjmlResult {
    html: string
    errors?: Array<{ message?: string }>
  }
  const mjml2html: (
    source: string,
    options?: { validationLevel?: 'strict' | 'soft' | 'skip'; minify?: boolean },
  ) => MjmlResult
  export default mjml2html
}
