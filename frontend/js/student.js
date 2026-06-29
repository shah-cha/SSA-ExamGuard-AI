let sessionId = null;
let studentId = null;
let examCode = null;
let questions = [];
let currentIndex = 0;
let answers = {}; // questionId -> Array of option strings
let timerInterval = null;
let totalDurationSeconds = 0;

let webcamStream = null;
let wsConnection = null;
let wsFrameInterval = null;

// Default fallback questions to keep the testing flow functional under all circumstances
const FALLBACK_QUESTIONS = [
    {
        id: 1,
        question_text: "Which protocol is standard for querying structured telemetry logs via FastMCP in ExamGuard AI?",
        options: ["HTTP Rest API only", "Model Context Protocol (MCP)", "GraphQL Subscriptions", "WebRTC Data Channels"],
        correct_answers: ["Model Context Protocol (MCP)"],
        single_answer: true,
        marks: 2.0
    },
    {
        id: 2,
        question_text: "Which facial landmark coordinates in MediaPipe FaceMesh are commonly analyzed to compute the horizontal gaze ratio?",
        options: ["Chin edge & Forehead", "Nose tip & Eye outer corners", "Mouth corners & Eyebrows", "Cheekbones only"],
        correct_answers: ["Nose tip & Eye outer corners"],
        single_answer: true,
        marks: 2.0
    },
    {
        id: 3,
        question_text: "What parameters are assessed in the proctoring vision engine to identify camera blockage or lens manipulation? (Select all that apply)",
        options: ["Mean pixel brightness", "Standard deviation of pixel contrast", "Webcam resolution limitations", "Presence of multiple face landmarks"],
        correct_answers: ["Mean pixel brightness", "Standard deviation of pixel contrast"],
        single_answer: false,
        marks: 4.0
    }
];

// ==============================================================================
// Exam Launch Handler (Authentication & Verification)
// ==============================================================================
async function handleStartExam(event) {
    event.preventDefault();
    
    studentId = document.getElementById("student-id").value.trim();
    examCode = document.getElementById("student-exam-code").value.trim().toUpperCase();

    if (!studentId || !examCode) {
        showToast("Please enter both student ID and exam code.", "warning");
        return;
    }

    try {
        showLoading(true);

        // 1. Request Webcam Permission First (Proctor Policy compliance)
        try {
            webcamStream = await navigator.mediaDevices.getUserMedia({ 
                video: { width: 640, height: 480 },
                audio: false // audio not explicitly needed for core vision tests
            });
            
            const videoElement = document.getElementById("webcam-video");
            videoElement.srcObject = webcamStream;
            document.getElementById("camera-loading-overlay").style.display = "none";
            logTelemetryEvent("system_info", "Webcam initialized successfully.");
        } catch (camErr) {
            console.error("Camera access failed:", camErr);
            showToast("Proctoring Policy requires webcam validation. Exam start aborted.", "error");
            showLoading(false);
            return;
        }

        // 2. Start Exam Session on Server
        const session = await API.startSession(studentId, examCode);
        sessionId = session.session_id;

        // 3. Record session in localStorage registry
        const allSessions = JSON.parse(localStorage.getItem("all_sessions")) || [];
        allSessions.push({
            session_id: sessionId,
            student_id: studentId,
            exam_code: examCode
        });
        localStorage.setItem("all_sessions", JSON.stringify(allSessions));

        // 4. Load exam questions
        const cachedQuestions = JSON.parse(localStorage.getItem(`exam_${examCode}_questions`));
        const examMeta = JSON.parse(localStorage.getItem(`exam_${examCode}_meta`)) || {};
        
        if (cachedQuestions && cachedQuestions.length > 0) {
            questions = cachedQuestions;
            totalDurationSeconds = (examMeta.duration_minutes || 30) * 60;
        } else {
            // Load fallbacks if database cleared or questions absent
            questions = FALLBACK_QUESTIONS;
            totalDurationSeconds = 15 * 60; // 15 minutes default for fallback
            logTelemetryEvent("system_warning", "No questions found on server cache. Loaded fallback questionnaire.");
        }

        // Initialize empty answers map
        questions.forEach(q => {
            answers[q.id] = [];
        });

        // 5. Secure testing room transition
        document.getElementById("auth-panel").style.display = "none";
        document.getElementById("exam-panel").style.display = "grid";
        
        // Hide standard navbar navigation links to lock user in
        const navLinks = document.getElementById("navigation-links");
        if (navLinks) navLinks.style.display = "none";

        // Display Exam Info
        document.getElementById("exam-display-title").innerText = examMeta.title || "Proctored Examination Room";
        document.getElementById("exam-display-student").innerText = `Candidate: ${studentId} | Session: ${sessionId}`;

        // 6. Start timers, loops, WS, listeners
        startTimer(totalDurationSeconds);
        initWebSocket();
        startWebcamFrameDispatch();
        initComplianceListeners();
        
        // Try entering Fullscreen mode automatically (browser requirements)
        try {
            if (document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen();
            }
        } catch (fErr) {
            // Ignore if blocked by browser configs
        }

        // Render first question
        currentIndex = 0;
        renderQuestion();
        showToast("Secured testing room established. Begin exam.", "success");

    } catch (err) {
        // Stop stream if start failed
        if (webcamStream) {
            webcamStream.getTracks().forEach(track => track.stop());
        }
        // Fetch error triggered standard toast
    } finally {
        showLoading(false);
    }
}

// ==============================================================================
// Exam Countdown Timer
// ==============================================================================
function startTimer(durationSeconds) {
    let timer = durationSeconds;
    const timerElement = document.getElementById("timer-text");
    const timerBox = document.getElementById("countdown-timer");

    timerInterval = setInterval(() => {
        const minutes = Math.floor(timer / 60);
        const seconds = timer % 60;

        const displayMin = minutes < 10 ? "0" + minutes : minutes;
        const displaySec = seconds < 10 ? "0" + seconds : seconds;

        timerElement.innerText = `${displayMin}:${displaySec}`;

        // Danger zone highlights
        if (timer <= 60) {
            timerBox.classList.add("critical");
        }

        if (--timer < 0) {
            clearInterval(timerInterval);
            showToast("Time limit expired. Autocollating answers...", "warning");
            submitExam(true);
        }
    }, 1000);
}

// ==============================================================================
// Render Questionnaire Panel
// ==============================================================================
function renderQuestion() {
    const question = questions[currentIndex];
    
    // Set labels
    document.getElementById("question-index-label").innerText = `Question ${currentIndex + 1} of ${questions.length} (${question.marks} Marks)`;
    document.getElementById("question-display-text").innerText = question.question_text;

    // Render Choices options
    const choicesContainer = document.getElementById("question-choices-container");
    choicesContainer.innerHTML = "";

    const savedAnswers = answers[question.id] || [];

    question.options.forEach((option, index) => {
        const item = document.createElement("div");
        item.className = "choice-item";
        
        const isSelected = savedAnswers.includes(option);
        if (isSelected) item.classList.add("selected");

        const inputType = question.single_answer ? "radio" : "checkbox";
        const inputName = "exam-answers-choice";

        item.innerHTML = `
            <input type="${inputType}" name="${inputName}" value="${option}" ${isSelected ? "checked" : ""} onchange="handleAnswerChange(this, ${question.id}, ${question.single_answer})">
            <span>${option}</span>
        `;
        
        // Add click listener on card to check input
        item.addEventListener("click", (e) => {
            if (e.target.tagName !== "INPUT") {
                const inp = item.querySelector("input");
                inp.checked = !inp.checked;
                inp.dispatchEvent(new Event("change"));
            }
        });

        choicesContainer.appendChild(item);
    });

    // Handle Buttons States
    document.getElementById("prev-btn").disabled = currentIndex === 0;
    
    const nextBtn = document.getElementById("next-btn");
    const submitBtn = document.getElementById("submit-exam-btn");

    if (currentIndex === questions.length - 1) {
        nextBtn.style.display = "none";
        submitBtn.style.display = "inline-flex";
    } else {
        nextBtn.style.display = "inline-flex";
        submitBtn.style.display = "none";
    }

    renderDotIndicators();
}

function handleAnswerChange(inputElement, questionId, isSingle) {
    const choiceItem = inputElement.closest(".choice-item");
    
    if (isSingle) {
        // Clear all select styles
        document.querySelectorAll(".choice-item").forEach(item => item.classList.remove("selected"));
        if (inputElement.checked) {
            choiceItem.classList.add("selected");
            answers[questionId] = [inputElement.value];
        }
    } else {
        // Multiselect
        if (inputElement.checked) {
            choiceItem.classList.add("selected");
            if (!answers[questionId].includes(inputElement.value)) {
                answers[questionId].push(inputElement.value);
            }
        } else {
            choiceItem.classList.remove("selected");
            answers[questionId] = answers[questionId].filter(v => v !== inputElement.value);
        }
    }
}

function renderDotIndicators() {
    const dotsContainer = document.getElementById("question-dots-indicator");
    dotsContainer.innerHTML = "";
    
    questions.forEach((_, idx) => {
        const dot = document.createElement("div");
        dot.style.width = "10px";
        dot.style.height = "10px";
        dot.style.borderRadius = "50%";
        dot.style.background = idx === currentIndex ? "var(--accent-cyan)" : "rgba(255,255,255,0.15)";
        dot.style.transition = "background 0.3s";
        dot.style.cursor = "pointer";
        dot.onclick = () => {
            currentIndex = idx;
            renderQuestion();
        };
        dotsContainer.appendChild(dot);
    });
}

function navigateQuestion(direction) {
    currentIndex += direction;
    if (currentIndex >= 0 && currentIndex < questions.length) {
        renderQuestion();
    }
}

// ==============================================================================
// WebSocket Real-Time Visual Proctoring Stream
// ==============================================================================
function initWebSocket() {
    const wsUrl = `ws://127.0.0.1:8000/sessions/${sessionId}/proctor-stream`;
    wsConnection = new WebSocket(wsUrl);

    wsConnection.onopen = () => {
        logTelemetryEvent("system_info", "Live AI proctoring connection stream online.");
    };

    wsConnection.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            
            // 1. Update Sensory Badges
            updateSensoryBadges(data);

            // 2. Update Risk Ratings Dial
            updateRiskDial(data.integrity_risk || {});

            // 3. Log anomalies to console
            const anomalies = data.anomalies_detected || [];
            anomalies.forEach(anomaly => {
                let severity = "warning";
                if (anomaly === "face_missing" || anomaly === "multiple_faces" || anomaly === "camera_obstruction") {
                    severity = "critical";
                }
                
                // Capitalize
                const formatLabel = anomaly.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
                logTelemetryEvent(severity, `AI Proctor Flag: ${formatLabel}`);
            });

        } catch (e) {
            console.error("Error decoding websocket proctor packet:", e);
        }
    };

    wsConnection.onclose = () => {
        logTelemetryEvent("system_warning", "Live AI proctoring connection closed.");
    };

    wsConnection.onerror = (err) => {
        console.error("WS Error:", err);
        logTelemetryEvent("system_warning", "Telemetry transmission pipeline encountered an error.");
    };
}

// Stream webcam canvas frame base64 snapshots periodically
function startWebcamFrameDispatch() {
    const video = document.getElementById("webcam-video");
    const canvas = document.getElementById("telemetry-canvas");
    const ctx = canvas.getContext("2d");

    wsFrameInterval = setInterval(() => {
        if (wsConnection && wsConnection.readyState === WebSocket.OPEN && video.srcObject) {
            try {
                // Snap frame
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                
                // Get JPEG base64 string
                const base64Frame = canvas.toDataURL("image/jpeg", 0.4); // 0.4 quality keeps payload small

                wsConnection.send(base64Frame);
            } catch (err) {
                console.error("Failed to capture and stream canvas frame:", err);
            }
        }
    }, 2500); // 2.5 seconds loop intervals
}

function updateSensoryBadges(data) {
    // Face Detected
    const faceBadge = document.getElementById("sensor-face");
    if (data.face_count > 0) {
        setSensorBadgeState(faceBadge, "success", "Face Detected");
    } else {
        setSensorBadgeState(faceBadge, "danger", "No Face Detected");
    }

    // Multiple faces
    const multiFaceBadge = document.getElementById("sensor-multi-face");
    if (data.face_count > 1) {
        setSensorBadgeState(multiFaceBadge, "danger", "Multiple Faces");
    } else {
        setSensorBadgeState(multiFaceBadge, "success", "Single Candidate");
    }

    // Head Gaze
    const gazeBadge = document.getElementById("sensor-gaze");
    if (data.head_turned) {
        setSensorBadgeState(gazeBadge, "warning", "Looking Away");
    } else {
        setSensorBadgeState(gazeBadge, "success", "Looking Forward");
    }

    // Obstruction
    const container = document.getElementById("webcam-container");
    if (data.camera_obstructed) {
        container.classList.add("obstructed");
        logTelemetryEvent("critical", "Sensors indicate webcam lens obstruction.");
    } else {
        container.classList.remove("obstructed");
    }
}

function setSensorBadgeState(element, state, text) {
    element.className = `integrity-badge ${state}`;
    element.innerHTML = `
        <i class="fas ${state === 'success' ? 'fa-check-circle' : state === 'warning' ? 'fa-exclamation-circle' : 'fa-exclamation-triangle'}"></i>
        ${text}
    `;
}

function updateRiskDial(risk) {
    const score = risk.score !== undefined ? risk.score : 0.0;
    const category = risk.category || "Low";
    const reasoning = risk.reasoning || "No anomalies flagged.";

    const scoreDisplay = document.getElementById("risk-rating-score");
    const categoryDisplay = document.getElementById("risk-rating-category");
    const reasoningDisplay = document.getElementById("risk-rating-reasoning");
    const dial = document.getElementById("risk-rating-dial");

    scoreDisplay.innerText = `${score.toFixed(0)}%`;
    categoryDisplay.innerText = `${category} Risk`;
    reasoningDisplay.innerText = reasoning;

    // Reset dial classes
    dial.className = "risk-level-circle";
    
    if (category.toLowerCase() === "low") {
        dial.classList.add("low");
    } else if (category.toLowerCase() === "medium") {
        dial.classList.add("medium");
    } else {
        dial.classList.add("high");
    }
}

// ==============================================================================
// Secure Browser Compliance Event Handlers
// ==============================================================================
function initComplianceListeners() {
    // 1. Prevent Right-Click Context Menu
    document.addEventListener("contextmenu", handleContextMenuEvent);

    // 2. Prevent Copy/Paste
    document.addEventListener("copy", handleCopyPasteEvent);
    document.addEventListener("paste", handleCopyPasteEvent);

    // 3. Tab switching & window focus detection
    document.addEventListener("visibilitychange", handleVisibilityChangeEvent);
    window.addEventListener("blur", handleWindowBlurEvent);
    window.addEventListener("focus", handleWindowFocusEvent);

    // 4. Fullscreen compliance detection
    document.addEventListener("fullscreenchange", handleFullscreenChangeEvent);
    
    // 5. Prevent Keyboard shortcuts (like F12 or Ctrl+Shift+I for DevTools)
    document.addEventListener("keydown", handleKeyboardDevToolsPrevention);
}

function destroyComplianceListeners() {
    document.removeEventListener("contextmenu", handleContextMenuEvent);
    document.removeEventListener("copy", handleCopyPasteEvent);
    document.removeEventListener("paste", handleCopyPasteEvent);
    document.removeEventListener("visibilitychange", handleVisibilityChangeEvent);
    window.removeEventListener("blur", handleWindowBlurEvent);
    window.removeEventListener("focus", handleWindowFocusEvent);
    document.removeEventListener("fullscreenchange", handleFullscreenChangeEvent);
    document.removeEventListener("keydown", handleKeyboardDevToolsPrevention);
}

function handleContextMenuEvent(e) {
    e.preventDefault();
    showToast("Right-click context menu is disabled during the examination.", "warning");
    API.sendBrowserTelemetry(sessionId, "right_click_attempt", "Student attempted to open context menu.");
}

function handleCopyPasteEvent(e) {
    e.preventDefault();
    showToast("Clipboard copy/paste triggers are disabled during this session.", "warning");
    API.sendBrowserTelemetry(sessionId, "clipboard_manipulation", "Student attempted copy/paste action.");
}

function handleVisibilityChangeEvent() {
    if (document.hidden) {
        logTelemetryEvent("warning", "Tab switched detected.");
        API.sendBrowserTelemetry(sessionId, "tab_switch", "User navigated away from exam tab.");
        
        const badge = document.getElementById("sensor-browser");
        if (badge) setSensorBadgeState(badge, "danger", "Tab Switched");
    } else {
        const badge = document.getElementById("sensor-browser");
        if (badge) setSensorBadgeState(badge, "success", "Browser Focused");
    }
}

function handleWindowBlurEvent() {
    logTelemetryEvent("warning", "Browser window focus lost.");
    API.sendBrowserTelemetry(sessionId, "focus_lost", "User blurred the browser workspace.");
    
    const badge = document.getElementById("sensor-browser");
    if (badge) setSensorBadgeState(badge, "danger", "Window Out of Focus");
}

function handleWindowFocusEvent() {
    const badge = document.getElementById("sensor-browser");
    if (badge) setSensorBadgeState(badge, "success", "Browser Focused");
}

function handleFullscreenChangeEvent() {
    const badge = document.getElementById("sensor-fullscreen");
    if (!document.fullscreenElement) {
        logTelemetryEvent("critical", "Exited secure fullscreen viewport.");
        API.sendBrowserTelemetry(sessionId, "fullscreen_exit", "Candidate exited fullscreen exam environment.");
        
        if (badge) setSensorBadgeState(badge, "danger", "Window Windowed");
        showToast("Secure Proctor Policy requires Fullscreen mode. Please enter fullscreen.", "error");
    } else {
        if (badge) setSensorBadgeState(badge, "success", "Fullscreen Mode");
    }
}

function handleKeyboardDevToolsPrevention(e) {
    // Prevent F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+U
    if (
        e.keyCode === 123 || // F12
        (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74)) || // Ctrl+Shift+I / J
        (e.ctrlKey && e.keyCode === 85) // Ctrl+U (source view)
    ) {
        e.preventDefault();
        showToast("Developer inspecting options are disabled during the session.", "warning");
        API.sendBrowserTelemetry(sessionId, "developer_tools_attempt", "Candidate attempted keyboard inspector shortcut.");
    }
}

// ==============================================================================
// Telemetry Incident Feed Logger
// ==============================================================================
function logTelemetryEvent(severity, text) {
    const consoleElement = document.getElementById("telemetry-console");
    if (!consoleElement) return;

    const entry = document.createElement("div");
    const timestamp = new Date().toLocaleTimeString();
    entry.className = `telemetry-log-entry ${severity}`;
    entry.innerHTML = `<span>[${timestamp}]</span> <span>${text}</span>`;
    
    consoleElement.appendChild(entry);
    consoleElement.scrollTop = consoleElement.scrollHeight; // Auto Scroll
}

// ==============================================================================
// Exam Submission Workflows
// ==============================================================================
function confirmSubmitExam() {
    if (confirm("Are you sure you want to finish and submit your answers? This action is irreversible.")) {
        submitExam(false);
    }
}

async function submitExam(autoSubmitted = false) {
    clearInterval(timerInterval);
    clearInterval(wsFrameInterval);
    destroyComplianceListeners();

    // Close webcam streams
    if (webcamStream) {
        webcamStream.getTracks().forEach(track => track.stop());
    }

    // Close WebSocket
    if (wsConnection) {
        wsConnection.close();
    }

    // Exit Fullscreen
    try {
        if (document.exitFullscreen && document.fullscreenElement) {
            document.exitFullscreen();
        }
    } catch (err) {}

    try {
        showLoading(true);
        
        // Dispatch answers payload to API
        const result = await API.submitAnswers(sessionId, answers);
        
        // Render Result Dashboard Values
        document.getElementById("final-score-percent").innerText = `${((result.score / getTotalExamMarks()) * 100).toFixed(0)}%`;
        document.getElementById("final-score-marks").innerText = `${result.score.toFixed(1)} / ${getTotalExamMarks().toFixed(1)} Marks`;

        // Fetch final audit report summary for risk score verification
        const report = await API.getSessionReport(sessionId);
        
        const badge = document.getElementById("verdict-risk-badge");
        const category = report.risk_summary.category || "Low";
        badge.innerText = `${category} Risk`;
        badge.className = `badge badge-${category.toLowerCase() === 'low' ? 'success' : category.toLowerCase() === 'medium' ? 'warning' : 'danger'}`;
        
        document.getElementById("verdict-risk-score").innerText = `Assessment Score: ${report.risk_summary.score.toFixed(1)}%`;
        document.getElementById("verdict-risk-reasoning").innerText = report.risk_summary.reasoning;

        // Display results view
        document.getElementById("exam-panel").style.display = "none";
        document.getElementById("results-panel").style.display = "block";

    } catch (err) {
        // API toast
    } finally {
        showLoading(false);
    }
}

function getTotalExamMarks() {
    return questions.reduce((sum, q) => sum + (q.marks || 1.0), 0);
}

function redirectToReport() {
    window.location.href = `report.html?session_id=${sessionId}`;
}
