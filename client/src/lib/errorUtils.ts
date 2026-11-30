export function getErrorMessage(error: unknown): string {
    if (error && typeof error === 'object') {
        const err = error as { response?: { data?: { message?: string } }; message?: string };
        if (err.response?.data?.message) return err.response.data.message;
        if (err.message) return err.message;
    }
    return 'An unexpected error occurred';
}
