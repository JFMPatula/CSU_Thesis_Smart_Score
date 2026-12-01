import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { supabase } from '@/lib/supabase';

/**
 * Interface for Student data
 */
export interface Student {
    id?: number;
    created_at?: string;
    fullname: string; // Required, cannot be null
    score: number | null;
    remarks: string | null;
    answer_key_id: number | null;
    image_url: string | null;
    answers: any | null; // JSONB data
    student_id: string; // Required, cannot be null
    user_id?: string | null;
    claim_code_hash?: string | null;
    needs_review?: boolean;
    review_status?: 'pending_review' | 'finalized';
    finalized_at?: string | null;
    finalized_by?: string | null;
    feedback_released?: boolean;
    quiz_title?: string | null;
    quiz_description?: string | null;
}

/**
 * Interface for creating student data
 */
export interface StudentInput {
    fullname: string; // Required for creation
    score?: number | null;
    remarks?: string | null;
    answer_key_id: number; // Required for creation
    image_url?: string | null;
    answers?: any | null;
    student_id: string; // Required for creation
}

/**
 * Interface for updating student data (partial updates allowed)
 */
export interface StudentUpdateInput {
    fullname?: string;
    score?: number | null;
    remarks?: string | null;
    answer_key_id?: number;
    image_url?: string | null;
    answers?: any | null;
    student_id?: string;
    needs_review?: boolean;
    review_status?: 'pending_review' | 'finalized';
    finalized_at?: string | null;
    finalized_by?: string | null;
}

/**
 * Pinia Store for managing students data
 * This store handles all CRUD operations for students
 */
export const useStudentsStore = defineStore('studentsData', () => {
    // State
    const students = ref<Student[]>([]);
    const currentStudent = ref<Student | null>(null);
    const loading = ref(false);
    const error = ref<string | null>(null);

    // Computed
    const studentCount = computed(() => students.value.length);

    const studentsByAnswerKey = computed(() => (answerKeyId: number) =>
        students.value.filter(student => student.answer_key_id === answerKeyId)
    );

    const averageScore = computed(() => {
        const validScores = students.value
            .map(student => student.score)
            .filter((score): score is number => score !== null && score !== undefined);

        if (validScores.length === 0) return 0;
        return validScores.reduce((sum, score) => sum + score, 0) / validScores.length;
    });

    const topPerformers = computed(() =>
        students.value
            .filter(student => student.score !== null)
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, 10)
    );

    /**
     * Fetch all students
     */
    const fetchStudents = async () => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: fetchError } = await supabase
                .from('students')
                .select('*')
                .order('created_at', { ascending: false });

            if (fetchError) throw fetchError;

            students.value = data || [];
            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to fetch students';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Fetch students by answer key ID
     */
    const fetchStudentsByAnswerKey = async (answerKeyId: number) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: fetchError } = await supabase
                .from('students')
                .select('*')
                .eq('answer_key_id', answerKeyId)
                .order('score', { ascending: false });

            if (fetchError) throw fetchError;

            return { data: data || [], error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to fetch students for answer key';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Search student records by exact student id and/or full name (public RPC)
     */
    const searchStudentRecords = async (
        answerKeyId: number,
        studentId: string,
        fullname: string,
    ) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: searchError } = await supabase.rpc('search_student_records', {
                p_answer_key_id: answerKeyId,
                p_student_id: studentId.trim(),
                p_fullname: fullname.trim(),
            });

            if (searchError) throw searchError;

            return { data: (data || []) as Student[], error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to search student records';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Claim previously submitted (anonymous) records for the signed-in student.
     * Matches on the same student ID and full name used during the quiz.
     */
    const claimStudentRecords = async (studentId: string, fullname: string, claimCode?: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: claimError } = await supabase.rpc('claim_student_records', {
                p_student_id: studentId.trim(),
                p_fullname: fullname.trim(),
                p_claim_code: claimCode?.trim() || null,
            });

            if (claimError) throw claimError;

            return { count: Number(data || 0), error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to link previous results';
            return { count: 0, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Fetch the signed-in student's own quiz results.
     */
    const fetchMyResults = async () => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: fetchError } = await supabase.rpc('get_my_student_results');

            if (fetchError) throw fetchError;

            return { data: (data || []) as Student[], error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to fetch your results';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Fetch a single student by ID
     */
    const fetchStudentById = async (id: number) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: fetchError } = await supabase
                .from('students')
                .select('*')
                .eq('id', id)
                .single();

            if (fetchError) throw fetchError;

            currentStudent.value = data;
            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to fetch student';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Create a new student record
     */
    const createStudent = async (studentData: StudentInput) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: createError } = await supabase
                .from('students')
                .insert([studentData])
                .select()
                .single();

            if (createError) throw createError;

            if (data) {
                students.value.unshift(data);
                currentStudent.value = data;
            }

            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to create student';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Update an existing student
     */
    const updateStudent = async (id: number, studentData: StudentUpdateInput) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: updateError } = await supabase
                .from('students')
                .update(studentData)
                .eq('id', id)
                .select()
                .single();

            if (updateError) throw updateError;

            if (data) {
                const index = students.value.findIndex(student => student.id === id);
                if (index !== -1) {
                    students.value[index] = data;
                }
                if (currentStudent.value?.id === id) {
                    currentStudent.value = data;
                }
            }

            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to update student';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const reviewAnswer = async (
        id: number,
        questionNumber: number,
        verdict: 'correct' | 'incorrect',
        note?: string,
    ) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: reviewError } = await supabase.rpc('teacher_review_answer', {
                p_student_id: id,
                p_question_number: questionNumber,
                p_verdict: verdict,
                p_note: note || null,
            });

            if (reviewError) throw reviewError;
            if (!data) throw new Error('Unable to save review');

            const updated = data as Student;
            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) students.value[index] = updated;
            if (currentStudent.value?.id === id) currentStudent.value = updated;

            return { data: updated, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to save review';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const confirmAiIncorrect = async (id: number, note?: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: confirmError } = await supabase.rpc('teacher_confirm_ai_incorrect', {
                p_student_id: id,
                p_note: note || null,
            });

            if (confirmError) throw confirmError;
            if (!data) throw new Error('Unable to confirm AI-incorrect answers');

            const updated = data as Student;
            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) students.value[index] = updated;
            if (currentStudent.value?.id === id) currentStudent.value = updated;

            return { data: updated, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to confirm AI-incorrect answers';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const finalizeCleanPapers = async (answerKeyId?: number | null, note?: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: finalizeError } = await supabase.rpc('teacher_finalize_clean_papers', {
                p_answer_key_id: answerKeyId ?? null,
                p_note: note || null,
            });

            if (finalizeError) throw finalizeError;
            await fetchStudents();

            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to finalize clean papers';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const finalizePaper = async (id: number, note?: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: finalizeError } = await supabase.rpc('teacher_finalize_student_paper', {
                p_student_id: id,
                p_note: note || null,
            });

            if (finalizeError) throw finalizeError;
            if (!data) throw new Error('Unable to finalize paper');

            const updated = data as Student;
            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) students.value[index] = updated;
            if (currentStudent.value?.id === id) currentStudent.value = updated;

            return { data: updated, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to finalize paper';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const reopenPaper = async (id: number, note?: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: reopenError } = await supabase.rpc('teacher_reopen_student_paper', {
                p_student_id: id,
                p_note: note || null,
            });

            if (reopenError) throw reopenError;
            if (!data) throw new Error('Unable to reopen paper');

            const updated = data as Student;
            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) students.value[index] = updated;
            if (currentStudent.value?.id === id) currentStudent.value = updated;

            return { data: updated, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to reopen paper';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Delete a student
     */
    const deleteStudent = async (id: number) => {
        loading.value = true;
        error.value = null;

        try {
            const { error: deleteError } = await supabase
                .from('students')
                .delete()
                .eq('id', id);

            if (deleteError) throw deleteError;

            students.value = students.value.filter(student => student.id !== id);
            if (currentStudent.value?.id === id) {
                currentStudent.value = null;
            }

            return { error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to delete student';
            return { error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const relinkStudentRecord = async (id: number, userId: string) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: relinkError } = await supabase.rpc('teacher_relink_student_record', {
                p_student_id: id,
                p_user_id: userId.trim(),
            });

            if (relinkError) throw relinkError;
            if (!data) throw new Error('The submission could not be re-linked');

            const { data: updated, error: fetchError } = await supabase
                .from('students')
                .select('*')
                .eq('id', id)
                .single();

            if (fetchError) throw fetchError;

            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) {
                students.value[index] = updated;
            }
            if (currentStudent.value?.id === id) {
                currentStudent.value = updated;
            }

            return { data: updated as Student, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to re-link submission';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    const clearStudentClaim = async (id: number) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: claimError } = await supabase.rpc('teacher_clear_student_claim', {
                p_student_id: id,
            });

            if (claimError) throw claimError;
            if (!data) throw new Error('The claim lock could not be cleared');

            const { data: updated, error: fetchError } = await supabase
                .from('students')
                .select('*')
                .eq('id', id)
                .single();

            if (fetchError) throw fetchError;

            const index = students.value.findIndex(student => student.id === id);
            if (index !== -1) {
                students.value[index] = updated;
            }
            if (currentStudent.value?.id === id) {
                currentStudent.value = updated;
            }

            return { data: updated as Student, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to clear claim lock';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Bulk create students (useful for batch submissions)
     */
    const createStudentsBulk = async (studentsData: StudentInput[]) => {
        loading.value = true;
        error.value = null;

        try {
            const { data, error: createError } = await supabase
                .from('students')
                .insert(studentsData)
                .select();

            if (createError) throw createError;

            if (data) {
                students.value.unshift(...data);
            }

            return { data, error: null };
        } catch (err) {
            error.value = err instanceof Error ? err.message : 'Failed to create students in bulk';
            return { data: null, error: error.value };
        } finally {
            loading.value = false;
        }
    };

    /**
     * Update student score and remarks
     */
    const updateStudentScore = async (id: number, score: number, remarks?: string) => {
        return await updateStudent(id, { score, remarks });
    };

    /**
     * Get statistics for a specific answer key
     */
    const getAnswerKeyStatistics = async (answerKeyId: number) => {
        const { data, error } = await fetchStudentsByAnswerKey(answerKeyId);

        if (error || !data) {
            return { error };
        }

        const validScores = data
            .map(student => student.score)
            .filter((score): score is number => score !== null && score !== undefined);

        const statistics = {
            totalStudents: data.length,
            gradedStudents: validScores.length,
            averageScore: validScores.length > 0 ?
                validScores.reduce((sum, score) => sum + score, 0) / validScores.length : 0,
            highestScore: validScores.length > 0 ? Math.max(...validScores) : 0,
            lowestScore: validScores.length > 0 ? Math.min(...validScores) : 0,
            passRate: validScores.length > 0 ?
                validScores.filter(score => score >= 75).length / validScores.length * 100 : 0
        };

        return { data: statistics, error: null };
    };

    /**
     * Clear all state
     */
    const clearState = () => {
        students.value = [];
        currentStudent.value = null;
        error.value = null;
    };

    /**
     * Set current student
     */
    const setCurrentStudent = (student: Student | null) => {
        currentStudent.value = student;
    };

    return {
        // State
        students,
        currentStudent,
        loading,
        error,

        // Computed
        studentCount,
        studentsByAnswerKey,
        averageScore,
        topPerformers,

        // Actions
        fetchStudents,
        fetchStudentsByAnswerKey,
        searchStudentRecords,
        claimStudentRecords,
        fetchMyResults,
        fetchStudentById,
        createStudent,
        updateStudent,
        reviewAnswer,
        confirmAiIncorrect,
        finalizeCleanPapers,
        finalizePaper,
        reopenPaper,
        deleteStudent,
        relinkStudentRecord,
        clearStudentClaim,
        createStudentsBulk,
        updateStudentScore,
        getAnswerKeyStatistics,
        clearState,
        setCurrentStudent,
    };
});
