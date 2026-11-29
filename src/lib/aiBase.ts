import { groqChatCompletion } from './groqClient';
import { supabase } from './supabase';
import { extractImageJson, transcribeImage } from './vision';

// Free-tier text model on this Groq key. No vision model is free on this
// account, so images are OCR'd locally (Tesseract) then structured to JSON here.
const TEXT_MODEL = 'openai/gpt-oss-120b';

interface AnswerKeyData {
  questions: Array<{
    question_number: number;
    question_text?: string;
    correct_answer: string;
    answer_type: 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay' | 'matching';
    options?: string[];
    points?: number;
    accepted_answers?: string[];
    grading_note?: string;
  }>;
  metadata?: {
    total_questions: number;
    subject?: string;
    difficulty?: string;
    instructions?: string;
  };
}

/**
 * Groq AI service for OCR-ing images locally and extracting structured answer keys
 * using the free-tier text model.
 */
export class GroqAIService {
  // Keep responses deterministic and easier to parse.
  private static readonly DEFAULT_TEMPERATURE = 0.1;

  /**
   * Process an image-only upload. OCRs the image locally with Tesseract,
   * then structures the text into answer-key JSON with the free text model.
   * @param imageBase64 - Base64 encoded image
   * @returns Structured answer key data
   */
  async processImageOnly(imageBase64: string): Promise<AnswerKeyData> {
    console.log('ðŸš€ Starting image processing:', {
      imageBase64Length: imageBase64.length,
      imageSize: `~${(imageBase64.length * 0.75 / 1024).toFixed(2)} KB`,
      stage: 'vision (structured)'
    });

    const structured = await this.extractAnswerKeyFromImage(imageBase64);
    if (structured) {
      console.log('âœ… Structured vision extraction complete:', {
        questions: structured.questions.length,
      });
      return structured;
    }
    console.warn('âš ï¸ Structured vision unavailable; falling back to OCR + text model.');

    const ocrText = await this.extractOcrTextFromBase64(imageBase64);
    if (!ocrText.trim().length) {
      console.warn('âš ï¸ OCR returned no text; unable to extract an answer key.');
      return {
        questions: [],
        metadata: { total_questions: 0, subject: 'Unknown', difficulty: 'Unknown' }
      };
    }

    return this.processTextOnly(ocrText);
  }

  /**
   * Process OCR text along with the image for context. OCR text is used
   * directly when present; otherwise the image is OCR'd locally first.
   * @param ocrText - Raw text extracted from OCR
   * @param imageBase64 - Base64 encoded image (used when ocrText is empty)
   * @returns Structured answer key data
   */
  async processWithVision(ocrText: string, imageBase64: string): Promise<AnswerKeyData> {
    if (imageBase64) {
      const structured = await this.extractAnswerKeyFromImage(imageBase64, (ocrText || '').slice(0, 4000));
      if (structured) {
        console.log('âœ… Structured vision extraction complete:', {
          questions: structured.questions.length,
        });
        return structured;
      }
      console.warn('âš ï¸ Structured vision unavailable; falling back to OCR text + text model.');
    }

    let text = (ocrText || '').trim();
    if (!text.length && imageBase64) {
      text = (await this.extractOcrTextFromBase64(imageBase64)).trim();
    }
    if (!text.length) {
      console.warn('âš ï¸ No OCR text available for processing.');
      return {
        questions: [],
        metadata: { total_questions: 0, subject: 'Unknown', difficulty: 'Unknown' }
      };
    }
    return this.processTextOnly(text);
  }

  /**
   * Process a student answer-sheet image. OCRs the image locally, then sends the
   * custom extraction prompt together with the OCR text to the free text model.
   * Returns the raw parsed JSON (preserves the student "answers" schema).
   * @param imageBase64 - Base64 encoded answer-sheet image
   * @param extractionPrompt - Student-specific extraction prompt
   * @returns Raw parsed JSON object
   */
  async processStudentAnswerSheet(
    imageBase64: string,
    extractionPrompt: string,
    quizId?: number,
    accessCode?: string,
  ): Promise<any> {
    console.log('🔍 Starting student answer sheet processing:', {
      imageBase64Length: imageBase64.length,
      imageSize: `~${(imageBase64.length * 0.75 / 1024).toFixed(2)} KB`,
      stage: 'vision (structured)'
    });

    // Read the sheet directly with the vision model. This works for anonymous
    // students too (public quiz page) and handles handwriting much better than
    // the OCR + text-model round trip.
    const structured = await extractImageJson(imageBase64, extractionPrompt, quizId, accessCode);
    const structuredAnswers = structured?.data?.answers;
    if (structured && Array.isArray(structuredAnswers) && structuredAnswers.length > 0) {
      console.log('âœ… Structured vision extraction complete:', {
        answers: structuredAnswers.length,
        engine: structured.engine,
      });
      return structured.data;
    }
    console.warn('âš ï¸ Structured vision unavailable; falling back to OCR + text model.');

    const ocrText = await this.extractOcrTextFromBase64(imageBase64);
    if (!ocrText.trim().length) {
      console.warn('âš ï¸ OCR returned no text from the answer sheet.');
      return { answers: [], metadata: { totalQuestions: 0, processedQuestions: 0 } };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      console.log('â„¹ï¸ Anonymous student: structuring OCR text locally.');
      return this.parseOcrAnswers(ocrText);
    }

    console.log('ðŸ”¤ Starting Student OCR Analysis:', {
      textLength: ocrText.length,
      model: TEXT_MODEL,
      textPreview: ocrText.substring(0, 300) + (ocrText.length > 300 ? '...' : '')
    });

    try {
      const chatCompletion = await groqChatCompletion({
        messages: [
          {
            role: 'system',
            content: this.createJsonOnlySystemPrompt()
          },
          {
            role: 'user',
            content: `${extractionPrompt}\n\n---\nOCR Extracted Text from the image:\n${ocrText}`
          }
        ],
        model: TEXT_MODEL,
        temperature: GroqAIService.DEFAULT_TEMPERATURE,
        max_completion_tokens: 4000,
        response_format: {
          type: 'json_object'
        }
      });

      const response = chatCompletion.choices?.[0]?.message?.content || '';
      console.log('ðŸ¤– Raw Student OCR Analysis Response:', {
        model: TEXT_MODEL,
        responseLength: response.length,
        rawResponse: response
      });

      const parsed = this.parseRawJson(response);
      if (Array.isArray(parsed?.answers) && parsed.answers.length > 0) {
        return parsed;
      }
      return this.parseOcrAnswers(ocrText);
    } catch (error) {
      console.warn('Student AI structuring failed, using local OCR parser:', error);
      return this.parseOcrAnswers(ocrText);
    }
  }

  private parseOcrAnswers(ocrText: string): any {
    const answers: Array<{
      questionNumber: number
      selectedAnswer: string
      confidence: number
    }> = []
    const seen = new Set<number>()
    const lines = ocrText.split(/\r?\n/)

    const addAnswer = (questionNumber: number, selectedAnswer: string) => {
      const answer = selectedAnswer.trim().replace(/^[:\-â€“â€”\s]+/, '')
      if (!answer || seen.has(questionNumber)) return
      seen.add(questionNumber)
      answers.push({ questionNumber, selectedAnswer: answer, confidence: 0.6 })
    }

    for (const line of lines) {
      const text = line.trim()
      if (!text) continue

      const labelled = text.match(/^(?:q(?:uestion)?\s*)?(\d{1,3})\s*[).:\-â€“â€”]\s*(.+)$/i)
      if (labelled) {
        addAnswer(Number(labelled[1]), labelled[2])
        continue
      }

      const spaced = text.match(/^(?:q(?:uestion)?\s*)?(\d{1,3})\s+([A-Da-d])\s*$/i)
      if (spaced) {
        addAnswer(Number(spaced[1]), spaced[2].toUpperCase())
        continue
      }

      const plain = text.match(/^(?:q(?:uestion)?\s*)?(\d{1,3})\s+(.+)$/i)
      if (plain) {
        addAnswer(Number(plain[1]), plain[2])
      }
    }

    answers.sort((a, b) => a.questionNumber - b.questionNumber)
    const maxQuestion = answers.reduce((max, answer) => Math.max(max, answer.questionNumber), 0)

    return {
      answers,
      metadata: {
        totalQuestions: maxQuestion,
        processedQuestions: answers.length,
        studentName: '',
        studentId: '',
        engine: 'tesseract-local',
      },
    }
  }

  /**
   * Process OCR text only (without image) using the free text model
   * @param ocrText - OCR extracted text from PDF/image
   * @returns Structured answer key data
   */
  async processTextOnly(ocrText: string): Promise<AnswerKeyData> {
    const prompt = this.createTextOnlyPrompt(ocrText);

    console.log('ðŸ”¤ Starting OCR Text Analysis:', {
      textLength: ocrText.length,
      model: TEXT_MODEL,
      promptLength: prompt.length,
      textPreview: ocrText.substring(0, 300) + (ocrText.length > 300 ? '...' : '')
    });

    try {
      const chatCompletion = await groqChatCompletion({
        messages: [
          {
            role: 'system',
            content: this.createJsonOnlySystemPrompt()
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        model: TEXT_MODEL,
        temperature: GroqAIService.DEFAULT_TEMPERATURE,
        max_completion_tokens: 4000,
        response_format: {
          type: 'json_object'
        }
      });

      const response = chatCompletion.choices?.[0]?.message?.content;
      console.log('ðŸ¤– Raw OCR Text Analysis Response:', {
        model: TEXT_MODEL,
        responseLength: response?.length || 0,
        rawResponse: response
      });

      return this.parseResponse(response || '');
    } catch (error) {
      console.error('Error with text-only processing:', error);
      throw new Error(`Text processing failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Read an answer-key image directly with the vision model and return a
   * validated answer key. Returns null when vision is unavailable or the
   * response does not contain a usable questions array.
   */
  private async extractAnswerKeyFromImage(
    imageBase64: string,
    hint = ''
  ): Promise<AnswerKeyData | null> {
    try {
      const result = await extractImageJson(
        imageBase64,
        this.createAnswerKeyVisionPrompt(hint)
      );
      const data = result?.data;
      if (!data || !Array.isArray(data.questions) || data.questions.length === 0) {
        return null;
      }
      return this.validateAndSanitizeData(data);
    } catch (error) {
      console.warn('Structured answer-key vision extraction failed:', error);
      return null;
    }
  }

  /**
   * Prompt for direct answer-key image extraction.
   */
  private createAnswerKeyVisionPrompt(hint = ''): string {
    return `You are an expert educational assessment analyzer. Read the attached answer-key image directly (printed or handwritten) and extract the answer key.

Return a JSON object with the following structure:
{
  "questions": [
    {
      "question_number": 1,
      "question_text": "Optional question text if clearly visible",
      "correct_answer": "A",
      "answer_type": "multiple_choice",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "points": 1,
      "accepted_answers": [],
      "grading_note": ""
    }
  ],
  "metadata": {
    "total_questions": 10,
    "subject": "Optional subject if identifiable",
    "difficulty": "Optional difficulty level",
    "instructions": "Any special instructions found"
  }
}

Guidelines:
- Read the answers from the image, not from any hint text
- Parse all visible questions and their corresponding correct answers
- Determine answer types: multiple_choice, true_false, fill_blank, essay, matching
- Look for patterns like "1. A", "Question 1: B", "1) True", etc.
- Include question text if present
- Leave accepted_answers and grading_note empty unless they are explicitly visible; teachers add grading rules later
- For multiple choice, extract all available options if listed
- Handle handwriting and OCR-style inconsistencies gracefully
- Count total questions based on parsed content
- Return valid JSON only, no additional text or explanations${hint.trim() ? `

OCR hint (may contain errors; always trust the image over this hint):
${hint.trim()}` : ''}`;
  }

  /**
   * Create prompt for text-only processing using OCR extracted text
   */
  private createTextOnlyPrompt(ocrText: string): string {
    return `You are an expert educational assessment analyzer. I have extracted text from an answer key document using OCR.

OCR Extracted Text:
${ocrText}

Please analyze this text and extract the answer key information. Return a JSON object with the following structure:

{
  "questions": [
    {
      "question_number": 1,
      "question_text": "Optional question text if clearly visible",
      "correct_answer": "A",
      "answer_type": "multiple_choice",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "points": 1,
      "accepted_answers": [],
      "grading_note": ""
    }
  ],
  "metadata": {
    "total_questions": 10,
    "subject": "Optional subject if identifiable",
    "difficulty": "Optional difficulty level",
    "instructions": "Any special instructions found"
  }
}

Guidelines:
- Parse all text carefully to identify answer patterns
- Extract question numbers and their corresponding correct answers
- Determine answer types: multiple_choice, true_false, fill_blank, essay, matching
- Look for patterns like "1. A", "Question 1: B", "1) True", etc.
- Include question text if present in the OCR text
- Leave accepted_answers and grading_note empty unless they are explicitly visible; teachers add grading rules later
- For multiple choice, extract all available options if listed
- Handle OCR errors and inconsistencies gracefully
- Look for headers, titles, or labels that indicate this is an answer key
- Count total questions based on parsed content
- Return valid JSON only, no additional text or explanations`;
  }

  /**
   * Parse AI response into structured data
   */
  private parseResponse(content: string): AnswerKeyData {
    console.log('ðŸ” Parsing AI Response:', {
      contentLength: content.length,
      rawContent: content
    });

    try {
      // Some reasoning models prepend a `thinking` block before the answer.
      // Strip it so JSON extraction is reliable.
      const cleanedContent = this.stripThinkingPreamble(content);

      // 1) Try to parse as-is.
      const direct = this.tryParseJson(cleanedContent);
      if (direct) {
        const sanitizedData = this.validateAndSanitizeData(direct);
        return sanitizedData;
      }

      // 2) Extract first JSON object.
      const jsonMatch = this.extractFirstJsonObject(cleanedContent);
      if (!jsonMatch) {
        console.error('âŒ No JSON found in AI response:', {
          content,
          contentPreview: content.substring(0, 500) + '...'
        });
        throw new Error('No JSON found in response');
      }

      console.log('ðŸ“ JSON extracted from AI response:', {
        jsonString: jsonMatch[0],
        jsonLength: jsonMatch[0].length
      });

  const repaired = this.repairCommonJsonIssues(jsonMatch);
  const parsedData = JSON.parse(repaired);

      console.log('âœ… Successfully parsed JSON from AI:', {
        parsedData,
        questionsFound: parsedData.questions?.length || 0,
        metadata: parsedData.metadata
      });

      // Validate and sanitize the response
      const sanitizedData = this.validateAndSanitizeData(parsedData);

      console.log('ðŸ”§ Data validation and sanitization complete:', {
        originalQuestions: parsedData.questions?.length || 0,
        sanitizedQuestions: sanitizedData.questions.length,
        sanitizedData
      });

      return sanitizedData;
    } catch (error) {
      console.error('âŒ Error parsing AI response:', {
        error,
        content,
        contentType: typeof content,
        contentPreview: content.substring(0, 1000)
      });
      // Return basic structure if parsing fails
      return {
        questions: [],
        metadata: {
          total_questions: 0,
          subject: 'Unknown',
          difficulty: 'Unknown'
        }
      };
    }
  }

  /**
   * Parse an AI response into raw JSON without the answer-key sanitization.
   * Used for student answer sheets that return an "answers" schema.
   */
  private parseRawJson(content: string): any {
    console.log('ðŸ” Parsing Raw AI Response:', {
      contentLength: content.length,
      rawContent: content
    });

    try {
      const cleanedContent = this.stripThinkingPreamble(content);
      const direct = this.tryParseJson(cleanedContent);
      if (direct) return direct;

      const jsonMatch = this.extractFirstJsonObject(cleanedContent);
      if (!jsonMatch) {
        console.error('âŒ No JSON found in AI response:', {
          contentPreview: content.substring(0, 500)
        });
        throw new Error('No JSON found in response');
      }

      return JSON.parse(this.repairCommonJsonIssues(jsonMatch));
    } catch (error) {
      console.error('âŒ Error parsing raw AI response:', {
        error,
        contentPreview: content.substring(0, 1000)
      });
      return { answers: [], metadata: { totalQuestions: 0, processedQuestions: 0 } };
    }
  }

  /**
   * Validate and sanitize parsed data
   */
  private validateAndSanitizeData(data: any): AnswerKeyData {
    const sanitized: AnswerKeyData = {
      questions: [],
      metadata: {
        total_questions: 0,
        subject: data.metadata?.subject || 'Unknown',
        difficulty: data.metadata?.difficulty || 'Unknown',
        instructions: data.metadata?.instructions || ''
      }
    };

    if (Array.isArray(data.questions)) {
      sanitized.questions = data.questions.map((q: any, index: number) => ({
        question_number: q.question_number || (index + 1),
        question_text: q.question_text || '',
        correct_answer: q.correct_answer || '',
        answer_type: this.validateAnswerType(q.answer_type),
        options: Array.isArray(q.options) ? q.options : [],
        points: typeof q.points === 'number' ? q.points : 1,
        accepted_answers: Array.isArray(q.accepted_answers)
          ? q.accepted_answers.map((value: unknown) => String(value).trim()).filter(Boolean)
          : [],
        grading_note: typeof q.grading_note === 'string' ? q.grading_note.trim() : ''
      }));
    }

    if (sanitized.metadata) {
      sanitized.metadata.total_questions = sanitized.questions.length;
    }
    return sanitized;
  }

  /**
   * Validate answer type
   */
  private validateAnswerType(type: string): 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay' | 'matching' {
    const validTypes: Array<'multiple_choice' | 'true_false' | 'fill_blank' | 'essay' | 'matching'> = [
      'multiple_choice', 'true_false', 'fill_blank', 'essay', 'matching'
    ];

    return validTypes.includes(type as any) ? type as any : 'multiple_choice';
  }

  /**
   * Some responses include markdown fences, trailing commas, or other minor issues.
   * These helpers make parsing more resilient.
   */
  private tryParseJson(text: string): any | null {
    const cleaned = text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '');

    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }

  private extractFirstJsonObject(text: string): string | null {
    const match = text.match(/\{[\s\S]*\}/);
    return match?.[0] ?? null;
  }

  /**
   * Some reasoning models emit a `thinking` block that ends with a
   * ` response` marker. Remove everything before it to leave clean JSON.
   */
  private stripThinkingPreamble(text: string): string {
    const marker = '\n response\n';
    const index = text.lastIndexOf(marker);
    if (index === -1) return text;
    return text.slice(index + marker.length);
  }

  private repairCommonJsonIssues(jsonLike: string): string {
    // Remove trailing commas before } or ]
    return jsonLike
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/\u0000/g, '')
      .trim();
  }

  private createJsonOnlySystemPrompt(): string {
    return [
      'You are a careful extraction engine.',
      'Return ONLY a single valid JSON object and nothing else.',
      'Do not wrap it in markdown fences.',
      'Use double quotes for all keys and string values.',
      'If a field is unknown, use an empty string or omit optional fields.',
    ].join(' ');
  }

  /**
   * Extract and parse text from an image, preferring the Gemini vision model
   * and falling back to local Tesseract OCR.
   */
  private async extractOcrTextFromBase64(imageBase64: string): Promise<string> {
    try {
      const { text } = await transcribeImage(imageBase64);
      return text;
    } catch (e) {
      console.warn('OCR fallback failed:', e);
      return '';
    }
  }


}

/**
 * Initialize Groq AI service with API key from environment
 */
export function createGroqAIService(): GroqAIService {
  return new GroqAIService();
}

