import { describe, expect, it } from 'vitest'
import { classifyPdfError, PdfLoadError } from './pdf'

describe('classifyPdfError', () => {
  it('treats pdf.js password exceptions as password errors', () => {
    const error = Object.assign(new Error('No password given'), { name: 'PasswordException' })
    expect(classifyPdfError(error)).toMatchObject({ code: 'password' })
  })

  it.each([
    Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' }),
    new Error('boom'),
    'plain string',
    null,
  ])('treats everything else as invalid (%s)', (error) => {
    const result = classifyPdfError(error)
    expect(result).toBeInstanceOf(PdfLoadError)
    expect(result.code).toBe('invalid')
  })

  it('keeps an already classified error', () => {
    const error = new PdfLoadError('password', 'x')
    expect(classifyPdfError(error)).toBe(error)
  })
})
