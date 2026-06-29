// Global Chart References to allow updating/destroying on reload
let riskChartInstance = null;
let submissionChartInstance = null;

// ==============================================================================
// Section Tab Switcher
// ==============================================================================
function switchSection(sectionId, btnElement) {
    // Deactivate all buttons
    document.querySelectorAll(".sidebar-btn").forEach(btn => btn.classList.remove("active"));
    // Deactivate all panels
    document.querySelectorAll(".section-panel").forEach(panel => panel.classList.remove("active"));

    // Activate selected
    btnElement.classList.add("active");
    document.getElementById(sectionId).classList.add("active");
    
    // Auto-focus exam code in search if switching to analytics
    if (sectionId === "analytics-section") {
        document.getElementById("analytics-exam-code").focus();
    }
}

// ==============================================================================
// Dynamic Options Field Management
// ==============================================================================
function addOptionField() {
    const container = document.getElementById("options-inputs-container");
    const count = container.children.length;
    
    const wrapper = document.createElement("div");
    wrapper.className = "option-input-wrapper";

    const type = document.getElementById("question-answer-type").value === "single" ? "radio" : "checkbox";
    
    wrapper.innerHTML = `
        <input type="${type}" name="correct-option-marker" class="option-marker" value="${count}">
        <input type="text" class="form-control option-text" placeholder="Option ${count + 1} text content" required>
    `;
    container.appendChild(wrapper);
}

function removeLastOptionField() {
    const container = document.getElementById("options-inputs-container");
    const count = container.children.length;
    if (count > 2) {
        container.removeChild(container.lastChild);
    } else {
        showToast("Questions must have at least two answers options.", "warning");
    }
}

function toggleMultiAnswerSelect() {
    const isSingle = document.getElementById("question-answer-type").value === "single";
    const markers = document.querySelectorAll(".option-marker");
    
    markers.forEach(marker => {
        marker.type = isSingle ? "radio" : "checkbox";
        marker.name = "correct-option-marker";
    });
}

// ==============================================================================
// Create Exam Handler
// ==============================================================================
async function handleCreateExam(event) {
    event.preventDefault();
    
    const title = document.getElementById("exam-title").value.trim();
    const duration = document.getElementById("exam-duration").value;
    const teacher = document.getElementById("exam-teacher").value.trim();
    const submitBtn = event.target.querySelector("button[type='submit']");
    const spinner = submitBtn.querySelector(".btn-spinner");

    try {
        submitBtn.disabled = true;
        if (spinner) spinner.style.display = "inline-block";

        const exam = await API.createExam(title, duration, teacher);
        
        // Show result box
        document.getElementById("display-code").innerText = exam.exam_code;
        document.getElementById("exam-code-result").style.display = "flex";
        
        // Cache exam title/details locally for convenience
        localStorage.setItem(`exam_${exam.exam_code}_meta`, JSON.stringify(exam));
        
        showToast(`Exam '${title}' successfully created.`, "success");
        event.target.reset();
    } catch (err) {
        // Handled by API layer toast
    } finally {
        submitBtn.disabled = false;
        if (spinner) spinner.style.display = "none";
    }
}

function copyExamCode() {
    const code = document.getElementById("display-code").innerText;
    navigator.clipboard.writeText(code).then(() => {
        showToast("Exam code copied to clipboard.", "success");
    }).catch(() => {
        showToast("Failed to copy code to clipboard.", "error");
    });
}

// ==============================================================================
// Add Question Handler
// ==============================================================================
async function handleAddQuestion(event) {
    event.preventDefault();
    
    const examCode = document.getElementById("question-exam-code").value.trim().toUpperCase();
    const questionText = document.getElementById("question-text").value.trim();
    const marks = document.getElementById("question-marks").value;
    const isSingle = document.getElementById("question-answer-type").value === "single";
    
    // Parse options and identify correct answers
    const optionWrappers = document.querySelectorAll("#options-inputs-container .option-input-wrapper");
    const options = [];
    const correctAnswers = [];

    optionWrappers.forEach((wrapper, index) => {
        const text = wrapper.querySelector(".option-text").value.trim();
        const marker = wrapper.querySelector(".option-marker");
        options.push(text);
        
        if (marker.checked) {
            correctAnswers.push(text);
        }
    });

    if (correctAnswers.length === 0) {
        showToast("Please mark at least one option as the correct answer.", "warning");
        return;
    }

    try {
        const question = await API.addQuestion(examCode, questionText, options, correctAnswers, isSingle, marks);
        
        // Update LocalStorage cache for student dashboard question loading
        const cachedQuestionsKey = `exam_${examCode}_questions`;
        const localQuestions = JSON.parse(localStorage.getItem(cachedQuestionsKey)) || [];
        localQuestions.push(question);
        localStorage.setItem(cachedQuestionsKey, JSON.stringify(localQuestions));

        showToast(`Added question ID #${question.id} to Exam ${examCode}.`, "success");
        
        // Reset fields except exam code
        document.getElementById("question-text").value = "";
        document.querySelectorAll("#options-inputs-container .option-text").forEach(input => input.value = "");
        document.querySelectorAll("#options-inputs-container .option-marker").forEach((m, idx) => m.checked = idx === 0);
    } catch (err) {
        // Error toast triggered by API layer
    }
}

// ==============================================================================
// Publish Results Handler
// ==============================================================================
async function handlePublishExam(event) {
    event.preventDefault();
    
    const examCode = document.getElementById("publish-exam-code").value.trim().toUpperCase();

    try {
        const res = await API.publishExam(examCode);
        showToast(res.message || `Exam ${examCode} results successfully published.`, "success");
        event.target.reset();
    } catch (err) {
        // Error toast triggered by API layer
    }
}

// ==============================================================================
// Analytics and Session Reports Loader
// ==============================================================================
async function loadExamAnalytics() {
    const examCode = document.getElementById("analytics-exam-code").value.trim().toUpperCase();
    if (!examCode) {
        showToast("Please enter a valid Exam Code.", "warning");
        return;
    }

    try {
        const analytics = await API.getExamAnalytics(examCode);
        
        // Render Metric Values
        document.getElementById("metric-candidates").innerText = analytics.total_candidates;
        document.getElementById("metric-avg-score").innerText = analytics.average_score.toFixed(1);
        
        // Calculate high/critical cases count
        const riskDist = analytics.risk_distribution || {};
        const highAlerts = (riskDist.High || 0) + (riskDist.Critical || 0);
        document.getElementById("metric-alerts").innerText = highAlerts;
        
        // Retrieve cached metadata for active state or infer from candidates
        const meta = JSON.parse(localStorage.getItem(`exam_${examCode}_meta`));
        const statusElement = document.getElementById("metric-status");
        if (meta) {
            statusElement.innerText = meta.is_active ? "Active" : "Closed";
            statusElement.style.color = meta.is_active ? "var(--color-success)" : "var(--text-muted)";
        } else {
            statusElement.innerText = analytics.active_submissions > 0 ? "Active" : "Published";
            statusElement.style.color = "var(--color-info)";
        }

        // Display dashboard view
        document.getElementById("analytics-dashboard").style.display = "block";

        // Build Charts
        renderRiskChart(riskDist);
        renderSubmissionChart(analytics.active_submissions, analytics.total_candidates - analytics.active_submissions);

        // Fetch candidate lists from localStorage and fetch live statuses
        await renderCandidatesTable(examCode);
    } catch (err) {
        // Handled by API
    }
}

// Render Risk Doughnut Chart
function renderRiskChart(dist) {
    const ctx = document.getElementById("riskChart").getContext("2d");
    
    if (riskChartInstance) riskChartInstance.destroy();

    const categories = ["Low", "Medium", "High", "Critical"];
    const dataValues = categories.map(c => dist[c] || 0);

    riskChartInstance = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: categories,
            datasets: [{
                data: dataValues,
                backgroundColor: ["#10b981", "#f59e0b", "#ef4444", "#8b5cf6"],
                borderColor: "#0b0f19",
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { color: "#f3f4f6", font: { family: "Outfit" } }
                }
            }
        }
    });
}

// Render Submissions Bar Chart
function renderSubmissionChart(active, submitted) {
    const ctx = document.getElementById("submissionChart").getContext("2d");

    if (submissionChartInstance) submissionChartInstance.destroy();

    submissionChartInstance = new Chart(ctx, {
        type: "pie",
        data: {
            labels: ["Active Session", "Submitted Exam"],
            datasets: [{
                data: [active, submitted],
                backgroundColor: ["#4facfe", "#10b981"],
                borderColor: "#0b0f19",
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { color: "#f3f4f6", font: { family: "Outfit" } }
                }
            }
        }
    });
}

// Populate candidates table
async function renderCandidatesTable(examCode) {
    const tbody = document.getElementById("candidates-table-body");
    tbody.innerHTML = `
        <tr>
            <td colspan="6" style="padding: 2rem; text-align: center; color: var(--text-secondary);">
                <i class="fas fa-spinner fa-spin"></i> Fetching student session compliance...
            </td>
        </tr>
    `;

    const allSessions = JSON.parse(localStorage.getItem("all_sessions")) || [];
    const matchedSessions = allSessions.filter(s => s.exam_code === examCode);

    if (matchedSessions.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="padding: 2rem; text-align: center; color: var(--text-muted);">
                    No active student sessions registered for this exam.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = "";
    
    // Fetch live session report from backend for each cached student session
    for (const cachedSession of matchedSessions) {
        try {
            const report = await API.getSessionReport(cachedSession.session_id);
            
            const tr = document.createElement("tr");
            tr.style.borderBottom = "1px solid var(--border-color)";
            
            const dateStr = new Date().toLocaleTimeString(); // Fallback check-in time representation
            
            let statusBadge = `<span class="badge badge-info">${report.status}</span>`;
            if (report.status === "submitted") {
                statusBadge = `<span class="badge badge-success">submitted</span>`;
            } else if (report.status === "terminated") {
                statusBadge = `<span class="badge badge-danger">terminated</span>`;
            }

            const scoreDisplay = report.score_earned !== null ? `${report.score_earned.toFixed(1)}` : "Pending";
            
            tr.innerHTML = `
                <td style="padding: 1rem; font-family: monospace;">${report.session_id}</td>
                <td style="padding: 1rem; font-weight: 500;">${report.student_id}</td>
                <td style="padding: 1rem; color: var(--text-secondary);">${dateStr}</td>
                <td style="padding: 1rem;">${statusBadge}</td>
                <td style="padding: 1rem; font-weight: 600;">${scoreDisplay}</td>
                <td style="padding: 1rem;">
                    <a href="report.html?session_id=${report.session_id}" class="btn btn-outline" style="padding: 0.4rem 0.8rem; font-size: 0.8rem; border-radius: 6px;">
                        View Audit Report <i class="fas fa-arrow-right"></i>
                    </a>
                </td>
            `;
            tbody.appendChild(tr);
        } catch (err) {
            // Render table row placeholder on server retrieval failure (e.g. backend restarted clearing in-memory db)
            const tr = document.createElement("tr");
            tr.style.borderBottom = "1px solid var(--border-color)";
            tr.innerHTML = `
                <td style="padding: 1rem; font-family: monospace; color: var(--text-muted);">${cachedSession.session_id}</td>
                <td style="padding: 1rem; font-weight: 500;">${cachedSession.student_id}</td>
                <td style="padding: 1rem; color: var(--text-muted);">Unavailable</td>
                <td style="padding: 1rem;"><span class="badge badge-danger">Cleared</span></td>
                <td style="padding: 1rem; color: var(--text-muted);">---</td>
                <td style="padding: 1rem; color: var(--text-muted);">Session cleared from server memory</td>
            `;
            tbody.appendChild(tr);
        }
    }
}
