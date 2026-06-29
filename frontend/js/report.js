let reportData = null;
let chartInstance = null;

// ==============================================================================
// Page Initialization
// ==============================================================================
document.addEventListener("DOMContentLoaded", async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const sessionId = urlParams.get("session_id");

    if (!sessionId) {
        showToast("No Session ID provided in URL parameters.", "error");
        return;
    }

    try {
        showLoading(true);
        
        // Fetch report from server
        reportData = await API.getSessionReport(sessionId);
        
        // Try to fetch exam name from metadata
        let examNameDisplay = reportData.exam_code;
        const examMeta = JSON.parse(localStorage.getItem(`exam_${reportData.exam_code}_meta`));
        if (examMeta && examMeta.title) {
            examNameDisplay = `${examMeta.title} (${reportData.exam_code})`;
        } else {
            // Check analytics fallback
            try {
                const analytics = await API.getExamAnalytics(reportData.exam_code);
                examNameDisplay = `${analytics.title} (${reportData.exam_code})`;
            } catch (err) {}
        }

        // 1. Populate Metadata
        document.getElementById("report-student-id").innerText = reportData.student_id;
        document.getElementById("report-exam-name").innerText = examNameDisplay;
        document.getElementById("report-session-id").innerText = reportData.session_id;
        
        const scoreDisplay = reportData.score_earned !== null ? `${reportData.score_earned.toFixed(1)}` : "Pending";
        document.getElementById("report-final-score").innerText = scoreDisplay;

        // 2. Populate Risk Dial
        const risk = reportData.risk_summary || {};
        const score = risk.score !== undefined ? risk.score : 0.0;
        const category = risk.category || "Low";
        const reasoning = risk.reasoning || "No anomalies detected.";

        document.getElementById("report-risk-score").innerText = `${score.toFixed(0)}%`;
        document.getElementById("report-risk-category").innerText = `${category} Risk`;
        document.getElementById("report-risk-reasoning").innerText = reasoning;

        const dial = document.getElementById("report-risk-dial");
        dial.className = "risk-level-circle";
        if (category.toLowerCase() === "low") {
            dial.classList.add("low");
        } else if (category.toLowerCase() === "medium") {
            dial.classList.add("medium");
        } else {
            dial.classList.add("high");
        }

        // 3. Render Anomaly Chart Breakdown
        renderViolationsChart(reportData.violation_totals || {});

        // 4. Render Violation Timeline Audit
        renderTimeline(reportData.detailed_anomalies || []);

        // 5. Update Recommendation card
        updateRecommendation(category);

    } catch (err) {
        // API toast
    } finally {
        showLoading(false);
    }
});

// ==============================================================================
// Render Violations Breakdown Bar Chart
// ==============================================================================
function renderViolationsChart(totals) {
    const ctx = document.getElementById("violationsBarChart").getContext("2d");

    if (chartInstance) chartInstance.destroy();

    const labels = Object.keys(totals).map(k => k.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" "));
    const dataValues = Object.values(totals);

    if (labels.length === 0) {
        labels.push("No Violations");
        dataValues.push(0);
    }

    chartInstance = new Chart(ctx, {
        type: "bar",
        data: {
            labels: labels,
            datasets: [{
                label: "Incident Count",
                data: dataValues,
                backgroundColor: "rgba(0, 242, 254, 0.4)",
                borderColor: "rgba(0, 242, 254, 1)",
                borderWidth: 1.5,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: "#9ca3af", font: { family: "Outfit", size: 10 } }
                },
                y: {
                    grid: { color: "rgba(255,255,255,0.05)" },
                    ticks: { color: "#9ca3af", stepSize: 1, font: { family: "Outfit" } }
                }
            }
        }
    });
}

// ==============================================================================
// Render Timeline Audit Trail
// ==============================================================================
function renderTimeline(anomalies) {
    const container = document.getElementById("report-timeline-container");
    container.innerHTML = "";

    if (anomalies.length === 0) {
        container.innerHTML = `
            <div class="timeline-item info">
                <div class="timeline-time">---</div>
                <div class="timeline-content">
                    <h4>Nominal Compliance</h4>
                    <p>No browser switches or visual tracking anomalies recorded during the session duration.</p>
                </div>
            </div>
        `;
        return;
    }

    // Sort anomalies chronologically
    const sorted = [...anomalies].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    sorted.forEach(a => {
        const item = document.createElement("div");
        item.className = `timeline-item ${a.severity.toLowerCase()}`;
        
        const timeStr = new Date(a.timestamp).toLocaleTimeString();
        const typeLabel = a.event_type.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

        item.innerHTML = `
            <div class="timeline-time">${timeStr}</div>
            <div class="timeline-content">
                <h4>${typeLabel} (${a.severity.toUpperCase()})</h4>
                <p>${a.details}</p>
            </div>
        `;
        container.appendChild(item);
    });
}

// ==============================================================================
// Render Recommendation Cards
// ==============================================================================
function updateRecommendation(category) {
    const card = document.getElementById("report-recommendation-box");
    const text = document.getElementById("report-recommendation-text");

    card.className = "recommendation-card";

    if (category.toLowerCase() === "low") {
        card.classList.add("clear");
        text.innerHTML = `
            <strong>PASS - Integrity metrics within normal compliance bounds.</strong>
            <br>The candidate followed all browser security policies, stayed focused on the testing terminal, and webcam tracking logs indicate correct behavioral alignment. No manual teacher audit is required.
        `;
    } else if (category.toLowerCase() === "medium") {
        card.classList.add("warning");
        text.innerHTML = `
            <strong>FLAGGED FOR REVIEW - Minor compliance exceptions observed.</strong>
            <br>Integrity sensor logs recorded warning anomalies, such as window defocusing, tab navigation switches, or head gaze variations. Manual verification of session webcam logs is recommended prior to grade validation.
        `;
    } else {
        card.classList.add("escalate");
        text.innerHTML = `
            <strong>CONFIRMED DEVIATION - Critical integrity violations flagged.</strong>
            <br>Severe anomalies were detected by the system, including camera obstruction, absence of candidate face, or presence of multiple people in the camera field of view. Immediate academic review is strongly recommended.
        `;
    }
}

// ==============================================================================
// exportPDF: jsPDF Document Compilation
// ==============================================================================
function exportPDF() {
    if (!reportData) return;

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("p", "pt", "a4");
    
    // Page Dimensions
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 40;
    let y = 60;

    // Helper functions for spacing & styling
    const addHeader = (title) => {
        doc.setFillColor(15, 23, 42); // Navy Dark
        doc.rect(0, 0, pageWidth, 90, "F");
        
        doc.setFont("Helvetica", "bold");
        doc.setFontSize(22);
        doc.setTextColor(0, 242, 254); // Cyan Accent
        doc.text(title, margin, 50);

        doc.setFont("Helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(243, 244, 246);
        doc.text("EXAM INTEGRITY COMPLIANCE STATEMENT", margin, 70);
        y = 120;
    };

    const addFooter = (pageNum) => {
        doc.setFont("Helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(156, 163, 175);
        doc.text("Page " + pageNum, pageWidth - margin - 40, 800);
        doc.text("Generated by SSA ExamGuard AI Multi-Agent Audit Engine", margin, 800);
    };

    // --- Page 1: Metadata Overview ---
    addHeader("INTEGRITY AUDIT REPORT");
    addFooter(1);

    // Section: Candidate Metadata
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text("Session Metadata Information", margin, y);
    y += 20;

    // Draw metadata lines/grids
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(55, 65, 81);
    
    const metaInfo = [
        ["Student Identifier:", reportData.student_id],
        ["Exam Code Reference:", reportData.exam_code],
        ["Session ID Unique Identifier:", reportData.session_id],
        ["Final Grading Score Earned:", reportData.score_earned !== null ? reportData.score_earned.toFixed(1) : "Pending"],
        ["Exam Session Status:", reportData.status.toUpperCase()]
    ];

    metaInfo.forEach(item => {
        doc.setFont("Helvetica", "bold");
        doc.text(item[0], margin, y);
        doc.setFont("Helvetica", "normal");
        doc.text(String(item[1]), margin + 200, y);
        y += 20;
    });

    y += 20;

    // Section: Proctor Agent Verdict
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text("Proctor Agent Risk Verdict", margin, y);
    y += 20;

    const risk = reportData.risk_summary || {};
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(55, 65, 81);

    doc.setFont("Helvetica", "bold");
    doc.text("AI Assessed Risk Category:", margin, y);
    doc.setFont("Helvetica", "normal");
    doc.text(`${risk.category || "Low"} Risk (Score: ${(risk.score || 0.0).toFixed(0)}%)`, margin + 200, y);
    y += 20;

    doc.setFont("Helvetica", "bold");
    doc.text("Risk Explanation Reasoning:", margin, y);
    y += 15;
    doc.setFont("Helvetica", "normal");
    
    // Auto-wrap explanation text
    const reasoningText = risk.reasoning || "No violations flagged.";
    const splitReasoning = doc.splitTextToSize(reasoningText, pageWidth - (margin * 2));
    doc.text(splitReasoning, margin, y);
    y += (splitReasoning.length * 15) + 30;

    // Section: Violation count totals
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text("Integrity Violation Summary Counts", margin, y);
    y += 20;

    const totals = reportData.violation_totals || {};
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(55, 65, 81);

    const violationsList = Object.entries(totals);
    if (violationsList.length === 0) {
        doc.text("No security anomalies registered.", margin, y);
        y += 20;
    } else {
        violationsList.forEach(entry => {
            const cleanLabel = entry[0].split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
            doc.text(`${cleanLabel}:`, margin, y);
            doc.text(`${entry[1]} times`, margin + 200, y);
            y += 20;
        });
    }

    // --- Page 2: Detailed Timeline Trail ---
    doc.addPage();
    addHeader("INTEGRITY AUDIT REPORT");
    addFooter(2);

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text("Chronological Compliance Log Trail", margin, y);
    y += 25;

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(55, 65, 81);

    const anomalies = reportData.detailed_anomalies || [];
    if (anomalies.length === 0) {
        doc.text("Nominal session completion. No compliance anomalies detected.", margin, y);
        y += 20;
    } else {
        const sortedAnoms = [...anomalies].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        
        sortedAnoms.forEach(a => {
            const timeStr = new Date(a.timestamp).toLocaleTimeString();
            const label = a.event_type.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
            
            // Check page boundary
            if (y > 720) {
                doc.addPage();
                addHeader("INTEGRITY AUDIT REPORT");
                addFooter(3);
                y = 120;
                doc.setFont("Helvetica", "bold");
                doc.setFontSize(14);
                doc.setTextColor(15, 23, 42);
                doc.text("Chronological Compliance Log Trail (Cont.)", margin, y);
                y += 25;
                doc.setFont("Helvetica", "normal");
                doc.setFontSize(10);
                doc.setTextColor(55, 65, 81);
            }

            doc.setFont("Helvetica", "bold");
            doc.text(`[${timeStr}] ${label} (${a.severity.toUpperCase()})`, margin, y);
            y += 15;
            doc.setFont("Helvetica", "normal");
            
            const detailLines = doc.splitTextToSize(a.details, pageWidth - (margin * 2) - 20);
            doc.text(detailLines, margin + 20, y);
            y += (detailLines.length * 13) + 15;
        });
    }

    y += 20;

    // Auditor Signature Signoff
    if (y > 650) {
        doc.addPage();
        addHeader("INTEGRITY AUDIT REPORT");
        addFooter(4);
        y = 120;
    }
    
    y += 30;
    doc.setDrawColor(200, 200, 200);
    doc.line(margin, y, margin + 200, y);
    y += 15;
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(10);
    doc.text("Audit Signature (ExamGuard AI)", margin, y);

    // Save compiled file
    doc.save(`Integrity_Audit_Report_${reportData.student_id}.pdf`);
    showToast("Integrity PDF Report downloaded successfully.", "success");
}
