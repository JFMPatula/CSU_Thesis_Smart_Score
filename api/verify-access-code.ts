import { applyDurableRateLimit, getAdminClient, parseBody } from './_lib/http.js'

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  if (!(await applyDurableRateLimit(req, res, 30, 60_000, 'verify-access-code'))) return

  const admin = getAdminClient()
  if (!admin) {
    res.status(500).json({ error: 'Server is not configured' })
    return
  }

  const body = parseBody(req)
  const quizId = Number(body.quizId)
  const accessCode = typeof body.accessCode === 'string' ? body.accessCode.trim() : ''

  if (!Number.isInteger(quizId) || quizId <= 0) {
    res.status(400).json({ error: 'A valid quiz ID is required' })
    return
  }
  if (!accessCode) {
    res.status(400).json({ valid: false, error: 'Access code is required' })
    return
  }

  const { data: quiz, error } = await admin
    .from('answer_keys')
    .select('id, is_active, access_code')
    .eq('id', quizId)
    .maybeSingle()

  if (error) {
    console.error('Failed to verify access code:', error)
    res.status(503).json({ error: 'Verification temporarily unavailable' })
    return
  }
  if (!quiz || !quiz.is_active) {
    res.status(404).json({ valid: false, error: 'Quiz not found or inactive' })
    return
  }

  const requiredAccessCode = typeof quiz.access_code === 'string' ? quiz.access_code.trim() : ''
  if (!requiredAccessCode) {
    res.status(200).json({ valid: true })
    return
  }

  const valid = accessCode.toLowerCase() === requiredAccessCode.toLowerCase()
  if (!valid) {
    res.status(403).json({ valid: false, error: 'Invalid access code' })
    return
  }

  res.status(200).json({ valid: true })
}
