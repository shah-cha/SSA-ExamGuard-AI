const BASE_URL = "http://127.0.0.1:8000";

// ==============================================================================
// Dynamic Toast Utility
// ==============================================================================
function showToast(message, type = "info") {
    let container = document.querySelector(".toast-container");
    if (!container) {
        container = document.createElement("div");
        container.className = "toast-container";
        document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    
    let icon = "fa-info-circle";
    if (type === "success") icon = "fa-check-circle";
    if (type === "error") icon = "fa-exclamation-triangle";
    if (type === "warning") icon = "fa-exclamation-circle";

    toast.innerHTML = `
        <i class="fas ${icon}"></i>
        <div>${message}</div>
    `;

    container.appendChild(toast);

    // Slide out and remove after 4 seconds
    setTimeout(() => {
        toast.style.animation = "toastSlideIn 0.3s reverse forwards";
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 4000);
}

// ==============================================================================
// Loading Spinner Overlay Utility
// ==============================================================================
function showLoading(show = true) {
    let overlay = document.querySelector(".loading-overlay");
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "loading-overlay";
        overlay.innerHTML = `
            <div class="spinner"></div>
            <div style="font-size: 1.1rem; font-weight: 500;">Processing request...</div>
        `;
        document.body.appendChild(overlay);
    }

    if (show) {
        overlay.classList.add("active");
    } else {
        overlay.classList.remove("active");
    }
}

// ==============================================================================
// Global Fetch Hook with Error Handling & Loader Hooking
// ==============================================================================
async function apiCall(endpoint, options = {}, silent = false) {
    if (!silent) showLoading(true);
    
    const url = `${BASE_URL}${endpoint}`;
    
    // Set headers
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    const config = {
        method: "GET",
        ...options,
        headers
    };

    if (config.body && typeof config.body === "object") {
        config.body = JSON.stringify(config.body);
    }

    try {
        const response = await fetch(url, config);
        const data = await response.json();

        if (!response.ok) {
            const errorMessage = data.detail || `Server returned error status code: ${response.status}`;
            throw new Error(errorMessage);
        }

        return data;
    } catch (err) {
        console.error(`API Error on ${endpoint}:`, err);
        if (!silent) {
            showToast(err.message || "A network communication error occurred.", "error");
        }
        throw err;
    } finally {
        if (!silent) showLoading(false);
    }
}

// ==============================================================================
// Backend Endpoint Wrapper Functions
// ==============================================================================

const API = {
    // --- Teacher Actions ---
    async createExam(title, durationMinutes, createdBy) {
        return apiCall("/exams", {
            method: "POST",
            body: {
                title,
                duration_minutes: parseInt(durationMinutes),
                created_by: createdBy
            }
        });
    },

    async addQuestion(examCode, questionText, options, correctAnswers, singleAnswer = true, marks = 1.0) {
        return apiCall(`/exams/${examCode}/questions`, {
            method: "POST",
            body: {
                question_text: questionText,
                options,
                correct_answers: correctAnswers,
                single_answer: singleAnswer,
                marks: parseFloat(marks)
            }
        });
    },

    async publishExam(examCode) {
        return apiCall(`/exams/${examCode}/publish`, {
            method: "POST"
        });
    },

    async getExamAnalytics(examCode) {
        return apiCall(`/exams/${examCode}/analytics`);
    },

    // --- Student Actions ---
    async startSession(studentId, examCode) {
        return apiCall("/sessions/start", {
            method: "POST",
            body: {
                student_id: studentId,
                exam_code: examCode
            }
        });
    },

    async sendBrowserTelemetry(sessionId, eventType, details) {
        // Telemetry is often sent silently in background
        return apiCall(`/sessions/${sessionId}/browser-telemetry`, {
            method: "POST",
            body: {
                event_type: eventType,
                details
            }
        }, true);
    },

    async submitAnswers(sessionId, answers) {
        return apiCall(`/sessions/${sessionId}/submit`, {
            method: "POST",
            body: {
                answers
            }
        });
    },

    async getSessionReport(sessionId) {
        return apiCall(`/sessions/${sessionId}/report`);
    }
};
