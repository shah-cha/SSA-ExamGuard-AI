import os
import logging
from typing import Dict, List, Any, Optional
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from dotenv import load_dotenv

# Load configs
load_dotenv()

# Setup logging
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger("ExamGuardAI.API")

# Import system managers
from tools.db import db, ExamSession, Exam, Question, TelemetryEvent, RiskVerdict
from tools.vision import vision_engine
from agents.exam_management import exam_management_manager
from agents.student_monitoring import student_monitoring_manager
from agents.proctor import proctor_agent_manager
from agents.risk_assessment import risk_assessment_manager
from agents.teacher import teacher_agent_manager
from agents.report import report_agent_manager

app = FastAPI(
    title="SSA ExamGuard AI - Core MultiAgent Backend",
    description="Intelligent Virtual Proctoring System powered by Google ADK, Gemini, MediaPipe, and MCP.",
    version="1.0.0"
)

# CORS middleware for frontend clients
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==============================================================================
# Pydantic Schemas for Requests
# ==============================================================================

class CreateExamRequest(BaseModel):
    title: str = Field(..., example="Introduction to AI Safety")
    duration_minutes: int = Field(..., example=60)
    created_by: str = Field(..., example="Prof. Harrison")

class CreateQuestionRequest(BaseModel):
    question_text: str = Field(..., example="What does 'Goodhart's Law' state?")
    options: List[str] = Field(..., example=["An indicator ceases to be a good measure when it becomes a target", "Agents always optimize perfectly", "More parameters lead to overfitting"])
    correct_answers: List[str] = Field(..., example=["An indicator ceases to be a good measure when it becomes a target"])
    single_answer: bool = Field(True, example=True)
    marks: float = Field(1.0, example=1.0)

class StartSessionRequest(BaseModel):
    student_id: str = Field(..., example="stud_98765")
    exam_code: str = Field(..., example="E4A71B2F")

class BrowserTelemetryRequest(BaseModel):
    event_type: str = Field(..., example="tab_switch")  # fullscreen_exit, focus_lost, tab_switch, permission_denied
    details: str = Field(..., example="Switched to search engine tab.")

class SubmitAnswersRequest(BaseModel):
    answers: Dict[int, List[str]] = Field(..., description="Mapping of Question ID to Student Answers list")

# ==============================================================================
# Teacher APIs
# ==============================================================================

@app.post("/exams", response_model=Exam, tags=["Teacher"])
async def create_exam(req: CreateExamRequest):
    """Creates a secure exam code."""
    try:
        exam = exam_management_manager.create_exam(
            title=req.title,
            duration_minutes=req.duration_minutes,
            created_by=req.created_by
        )
        return exam
    except Exception as e:
        logger.error(f"Error creating exam: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/exams/{exam_code}/questions", response_model=Question, tags=["Teacher"])
async def add_question(exam_code: str, req: CreateQuestionRequest):
    """Authors a question sheet item for the specified exam."""
    try:
        question = teacher_agent_manager.add_question(
            exam_code=exam_code,
            question_text=req.question_text,
            options=req.options,
            correct_answers=req.correct_answers,
            single_answer=req.single_answer,
            marks=req.marks
        )
        return question
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/exams/{exam_code}/publish", tags=["Teacher"])
async def publish_results(exam_code: str):
    """Publishes grades for the exam and marks the code as closed."""
    try:
        teacher_agent_manager.publish_results(exam_code)
        return {"status": "success", "message": f"Results published. Exam {exam_code} is now closed."}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

@app.get("/exams/{exam_code}/analytics", tags=["Teacher"])
async def get_exam_analytics(exam_code: str):
    """Generates statistics and distributions across all exam candidates."""
    analytics = report_agent_manager.generate_exam_analytics(exam_code)
    if "error" in analytics:
        raise HTTPException(status_code=404, detail=analytics["error"])
    return analytics

# ==============================================================================
# Student APIs
# ==============================================================================

@app.post("/sessions/start", response_model=ExamSession, tags=["Student"])
async def start_exam_session(req: StartSessionRequest):
    """Validates exam codes and issues a proctored exam session ID."""
    try:
        session = exam_management_manager.start_session(
            student_id=req.student_id,
            exam_code=req.exam_code
        )
        return session
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/sessions/{session_id}/browser-telemetry", tags=["Student"])
async def send_browser_telemetry(session_id: str, req: BrowserTelemetryRequest, background_tasks: BackgroundTasks):
    """Submits tab switches, permission changes, or fullscreen losses during exam."""
    session = db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
    
    if session.status != "active":
        raise HTTPException(status_code=400, detail="Cannot send telemetry to inactive session.")

    student_monitoring_manager.evaluate_browser_event(
        session_id=session_id,
        event_type=req.event_type,
        details=req.details
    )

    # Queue async risk rating updates
    background_tasks.add_task(risk_assessment_manager.run_assessment, session_id)
    return {"status": "event_registered"}

@app.post("/sessions/{session_id}/submit", tags=["Student"])
async def submit_exam_answers(session_id: str, req: SubmitAnswersRequest):
    """Submits and grades candidate answers."""
    try:
        session = exam_management_manager.submit_session(
            session_id=session_id,
            answers=req.answers
        )
        # Evaluate final risk
        risk_assessment_manager.run_assessment(session_id)
        return {"status": "submitted", "score": session.score}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

@app.get("/sessions/{session_id}/report", tags=["Student"])
async def get_session_report(session_id: str):
    """Fetches candidate grade, violations profile, and risk assessment scorecard."""
    report = report_agent_manager.generate_session_report(session_id)
    if "error" in report:
        raise HTTPException(status_code=404, detail=report["error"])
    return report

# ==============================================================================
# Real-Time Webcam Stream (WebSocket Engine)
# ==============================================================================

@app.websocket("/sessions/{session_id}/proctor-stream")
async def proctor_stream(websocket: WebSocket, session_id: str):
    """
    Accepts raw webcam frames (base64) from the client web browser, runs CV checks 
    (MediaPipe/OpenCV), flags violations (Proctor Agent), updates risk assessment,
    and returns immediate feedback in real-time.
    """
    await websocket.accept()
    logger.info(f"Real-Time Video Proctor stream established for Session: {session_id}")

    try:
        while True:
            # Client sends frame as text/base64 string
            base64_frame = await websocket.receive_text()
            
            # 1. Vision Engine Preprocessing
            metrics = vision_engine.analyze_frame(base64_frame)
            
            # 2. Proctor Agent Assessment
            violations = proctor_agent_manager.evaluate_telemetry(session_id, metrics)
            
            # 3. Dynamic Risk Assessment Agent triggers if anomalies occur
            if violations:
                verdict = risk_assessment_manager.run_assessment(session_id)
            else:
                verdict = db.get_latest_risk_report(session_id)

            # Assemble real-time feedback packet
            feedback = {
                "face_count": metrics.get("face_count", 0),
                "head_turned": metrics.get("head_turned", False),
                "camera_obstructed": metrics.get("camera_obstructed", False),
                "low_light": metrics.get("low_light", False),
                "anomalies_detected": [v.event_type for v in violations],
                "integrity_risk": {
                    "score": verdict.risk_score if verdict else 0.0,
                    "category": verdict.risk_category if verdict else "Low",
                    "reasoning": verdict.reasoning if verdict else "No anomalies detected yet."
                }
            }
            await websocket.send_json(feedback)

    except WebSocketDisconnect:
        logger.info(f"Real-Time Video Proctor stream disconnected for Session: {session_id}")
    except Exception as e:
        logger.error(f"WebSocket pipeline error on session {session_id}: {e}")
        await websocket.close()

# ==============================================================================
# Health APIs & Server Run
# ==============================================================================

@app.get("/")
async def root():
    return {
        "status": "online",
        "message": "SSA ExamGuard AI MultAgent Proctor Engine active.",
        "endpoints": {
            "swagger_docs": "/docs",
            "api_health": "/health"
        }
    }

@app.get("/health")
async def health():
    import mediapipe as mp
    import cv2
    return {
        "status": "healthy",
        "mediapipe_version": mp.__version__,
        "opencv_version": cv2.__version__,
        "database_sessions_count": len(db.list_sessions()),
        "database_exams_count": len(db.list_exams())
    }

if __name__ == "__main__":
    import uvicorn
    # Check session timeouts periodically
    logger.info("Initializing server...")
    uvicorn.run("main:app", host=os.getenv("HOST", "0.0.0.0"), port=int(os.getenv("PORT", 8000)), reload=True)
