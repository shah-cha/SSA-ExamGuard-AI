import sys
import logging
from tools.db import db
from agents.exam_management import exam_management_manager
from agents.student_monitoring import student_monitoring_manager
from agents.proctor import proctor_agent_manager
from agents.risk_assessment import risk_assessment_manager
from agents.teacher import teacher_agent_manager
from agents.report import report_agent_manager
from mcp.server import add_manual_flag, query_session_telemetry, fetch_risk_history

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("Verify")

def run_checks():
    logger.info("Starting verification checks...")
    
    # 1. Clear DB
    db._init_db()
    
    # 2. Create Exam
    exam = exam_management_manager.create_exam(
        title="Verification Test Exam",
        duration_minutes=30,
        created_by="Verifier Agent"
    )
    assert exam.exam_code is not None, "Exam code generation failed"
    assert exam.title == "Verification Test Exam", "Exam title mismatch"
    logger.info(f"Exam created successfully. Code: {exam.exam_code}")
    
    # 3. Add Question
    q = teacher_agent_manager.add_question(
        exam_code=exam.exam_code,
        question_text="Is Google ADK awesome?",
        options=["Yes", "No"],
        correct_answers=["Yes"],
        single_answer=True,
        marks=5.0
    )
    assert q.id == 1, "Question numbering failed"
    assert len(exam.questions) == 1, "Question addition failed"
    logger.info("Question authored successfully.")
    
    # 4. Start Student Session
    session = exam_management_manager.start_session(
        student_id="student_verifier",
        exam_code=exam.exam_code
    )
    session_id = session.session_id
    assert session_id is not None, "Session ID generation failed"
    assert session.status == "active", "Session initialization state mismatch"
    logger.info(f"Student session started successfully. ID: {session_id}")
    
    # 5. Simulate Browser Telemetry
    student_monitoring_manager.evaluate_browser_event(
        session_id=session_id,
        event_type="tab_switch",
        details="Student switched tabs."
    )
    
    # Verify logging
    session = db.get_session(session_id)
    assert len(session.violations) == 1, "Telemetry logging failed"
    assert session.violations[0].event_type == "tab_switch", "Telemetry event type mismatch"
    logger.info("Browser telemetry event registered and logged.")
    
    # 6. Simulate Visual Proctoring Anomaly
    proctor_agent_manager.evaluate_telemetry(
        session_id=session_id,
        visual_metrics={
            "face_count": 0,
            "face_missing": True,
            "head_turned": False,
            "low_light": False,
            "camera_obstructed": False
        }
    )
    assert len(session.violations) == 2, "Proctor telemetry logging failed"
    logger.info("Visual telemetry event registered and logged.")
    
    # 7. Evaluate Risk
    verdict = risk_assessment_manager.run_assessment(session_id)
    assert verdict.risk_score > 0.0, "Risk rating assessment failed"
    assert verdict.risk_category in ["Medium", "High", "Critical"], "Risk category mapping failed"
    logger.info(f"Risk evaluation complete. Rating: {verdict.risk_category} ({verdict.risk_score:.1f})")
    
    # 8. Submit Answers
    exam_management_manager.submit_session(
        session_id=session_id,
        answers={1: ["Yes"]}
    )
    assert session.status == "submitted", "Session submission failed"
    assert session.score == 5.0, "Exam scoring/grading failed"
    logger.info("Exam submitted and graded successfully.")
    
    # 9. Verify MCP Server tool integration
    mcp_msg = add_manual_flag(session_id, "suspicious_talking", "Candidate whispering.")
    assert "Success" in mcp_msg, "MCP manual flag execution failed"
    
    tel_history = query_session_telemetry(session_id)
    assert "suspicious_talking" in tel_history, "MCP query session telemetry failed"
    
    risk_history = fetch_risk_history(session_id)
    assert "Score:" in risk_history, "MCP fetch risk history failed"
    logger.info("MCP server tools integration verified successfully.")
    
    # 10. Generate Reports
    session_report = report_agent_manager.generate_session_report(session_id)
    assert session_report["score_earned"] == 5.0, "Session report grading mismatch"
    
    exam_analytics = report_agent_manager.generate_exam_analytics(exam.exam_code)
    assert exam_analytics["total_candidates"] == 1, "Exam analytics aggregation mismatch"
    logger.info("Reports and analytics generated successfully.")
    
    logger.info("=======================================")
    logger.info("ALL VERIFICATION CHECKS PASSED!")
    logger.info("=======================================")

if __name__ == "__main__":
    try:
        run_checks()
        sys.exit(0)
    except AssertionError as e:
        logger.error(f"Verification failed: {e}")
        sys.exit(1)
    except Exception as e:
        logger.error(f"Unexpected error during verification: {e}")
        sys.exit(1)
