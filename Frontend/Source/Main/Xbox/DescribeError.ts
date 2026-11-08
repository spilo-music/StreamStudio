export function describeError(error: unknown, fallback = 'The request failed'): string {
  if (error instanceof Error && error.message !== '') {
    return error.message
  }
  if (typeof error === 'string' && error !== '') {
    return error
  }
  if (typeof error === 'object' && error !== null) {
    const message = (error as Record<string, unknown>)['message']
    if (typeof message === 'string' && message !== '') {
      return message
    }
  }
  return fallback
}
