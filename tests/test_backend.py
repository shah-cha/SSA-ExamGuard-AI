import pytest
from fastapi.testclient import TestClient
from main import app
from tools.db import db
from mcp.server import add_manual_flag, query_session_telemetry, fetch_risk_history

client = TestClient(app)

@pytest.fixture(autouse=True)
def run_before_and_after_tests():
    # Clear database state before each test
    db._init_db()
    yield

def test_health_endpoint():
    response = client.get("/")
    assert response.status_code == 200
    assert response.json()["status"] == "online"

def test_full_exam_lifecycle():
    # 1. Create an Exam (Teacher)
    exam_payload = {
        "title": "Data Structures & Algorithms",
        "duration_minutes": 45,
        "created_by": "Dr. Smith"
    }
    response = client.post("/exams", json=exam_payload)
    assert response.status_code == 200
    exam_data = response.json()
    exam_code = exam_data["exam_code"]
    assert exam_code is not None
    assert exam_data["title"] == "Data Structures & Algorithms"

    # 2. Add Questions (Teacher)
    question_payload = {
        "question_text": "What is the time complexity of searching in a Hash Map on average?",
        "options": ["O(1)", "O(n)", "O(log n)"],
        "correct_answers": ["O(1)"],
        "single_answer": True,
        "marks": 2.5
    }
    response = client.post(f"/exams/{exam_code}/questions", json=question_payload)
    assert response.status_code == 200
    assert response.json()["id"] == 1
    assert response.json()["marks"] == 2.5

    # 3. Start Exam Session (Student)
    session_payload = {
        "student_id": "student_alice",
        "exam_code": exam_code
    }
    response = client.post("/sessions/start", json=session_payload)
    assert response.status_code == 200
    session_data = response.json()
    session_id = session_data["session_id"]
    assert session_id is not None
    assert session_data["status"] == "active"

    # 4. Submit browser telemetry anomalies (Student)
    telemetry_payload = {
        "event_type": "tab_switch",
        "details": "User switched tabs to look at documentation."
    }
    response = client.post(f"/sessions/{session_id}/browser-telemetry", json=telemetry_payload)
    assert response.status_code == 200
    assert response.json()["status"] == "event_registered"

    # Check that telemetry event was logged in DB
    session = db.get_session(session_id)
    assert len(session.violations) == 1
    assert session.violations[0].event_type == "tab_switch"

    # 5. Send critical anomaly (fullscreen_exit)
    telemetry_payload2 = {
        "event_type": "fullscreen_exit",
        "details": "Alice minimized the window."
    }
    response = client.post(f"/sessions/{session_id}/browser-telemetry", json=telemetry_payload2)
    assert response.status_code == 200
    
    # 6. Submit answers
    submit_payload = {
        "answers": {
            "1": ["O(1)"]
        }
    }
    response = client.post(f"/sessions/{session_id}/submit", json=submit_payload)
    assert response.status_code == 200
    assert response.json()["score"] == 2.5

    # 7. Check student report card
    response = client.get(f"/sessions/{session_id}/report")
    assert response.status_code == 200
    report = response.json()
    assert report["score_earned"] == 2.5
    assert len(report["detailed_anomalies"]) == 2
    # Verify risk assessment score has been generated
    assert report["risk_summary"]["score"] > 0.0

    # 8. Check exam overall analytics (Teacher)
    response = client.get(f"/exams/{exam_code}/analytics")
    assert response.status_code == 200
    analytics = response.json()
    assert analytics["total_candidates"] == 1
    assert analytics["average_score"] == 2.5
    assert analytics["total_integrity_anomalies"] == 2

def test_mcp_tools():
    # Create mock session
    exam = exam_management_manager.create_exam("Math Exam", 30, "Teacher John")
    session = exam_management_manager.start_session("student_bob", exam.exam_code)
    session_id = session.session_id

    # 1. Log manual flag via MCP
    mcp_response = add_manual_flag(session_id, "suspicious_object", "Bob is holding a notebook.")
    assert "Success" in mcp_response

    # Verify log entry in telemetry
    telemetry_list = query_session_telemetry(session_id)
    assert "Manual Proctor Flag" in telemetry_list
    assert "Bob is holding a notebook." in telemetry_list

    # Assess risk
    risk_assessment_manager.run_assessment(session_id)
    risk_history = fetch_risk_history(session_id)
    assert "Score:" in risk_history
