import logging
import os
import uuid
from typing import List, Dict, Any, Optional
from datetime import datetime, timedelta
from tools.db import db, Exam, ExamSession, Question

# Try to import Google ADK components
ADK_AVAILABLE = False
try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.ExamManagementAgent")

EXAM_AGENT_INSTRUCTION = """
You are the Exam Management Agent. 
You control security lifecycle events of exams: creating codes, starting sessions, 
validating timer intervals, and handling submissions.
"""

class ExamManagementAgentManager:
    def __init__(self):
        self.agent = None
        if ADK_AVAILABLE:
            try:
                self.agent = Agent(
                    name="ExamManagementAgent",
                    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                    instruction=EXAM_AGENT_INSTRUCTION
                )
                logger.info("Google ADK Exam Management Agent created.")
            except Exception as e:
                logger.error(f"Failed to create Exam Management Agent: {e}")

    def create_exam(self, title: str, duration_minutes: int, created_by: str) -> Exam:
        """
        Creates an exam and registers a unique code.
        """
        exam_code = str(uuid.uuid4())[:8].upper()  # E.g., F83C1A2B
        exam = Exam(
            title=title,
            exam_code=exam_code,
            duration_minutes=duration_minutes,
            created_by=created_by,
            questions=[]
        )
        db.create_exam(exam)
        logger.info(f"Exam '{title}' created successfully by {created_by} with code: {exam_code}")
        return exam

    def validate_code(self, exam_code: str) -> bool:
        """
        Checks if an exam code is active and exists in the DB.
        """
        exam = db.get_exam(exam_code)
        return exam is not None and exam.is_active

    def start_session(self, student_id: str, exam_code: str) -> ExamSession:
        """
        Initializes a new exam proctoring session for a student.
        """
        if not self.validate_code(exam_code):
            raise ValueError(f"Invalid or inactive Exam Code: {exam_code}")
            
        session_id = f"sess_{uuid.uuid4().hex[:12]}"
        session = ExamSession(
            session_id=session_id,
            student_id=student_id,
            exam_code=exam_code,
            start_time=datetime.now(),
            status="active"
        )
        db.create_session(session)
        logger.info(f"Student {student_id} started session: {session_id} for exam: {exam_code}")
        return session

    def submit_session(self, session_id: str, answers: Dict[int, List[str]] = None) -> ExamSession:
        """
        Submits the student's exam answers and ends their session.
        """
        session = db.get_session(session_id)
        if not session:
            raise ValueError(f"Exam session {session_id} not found.")

        if session.status != "active":
            logger.warning(f"Session {session_id} is already in state '{session.status}'. Submission skipped.")
            return session

        session.status = "submitted"
        session.end_time = datetime.now()
        if answers:
            session.answers = answers

        # Auto grade simple questions (if key answers are present)
        exam = db.get_exam(session.exam_code)
        if exam:
            earned_score = 0.0
            for question in exam.questions:
                student_ans = session.answers.get(question.id, [])
                # Normalize and compare
                correct_norm = sorted([a.strip().lower() for a in question.correct_answers])
                student_norm = sorted([a.strip().lower() for a in student_ans])
                if correct_norm == student_norm and len(correct_norm) > 0:
                    earned_score += question.marks
            session.score = earned_score
            logger.info(f"Graded session {session_id}. Score: {earned_score} marks.")

        logger.info(f"Exam session {session_id} submitted successfully.")
        return session

    def check_time_expirations(self):
        """
        Scan all active sessions and auto-submit if duration exceeded.
        """
        now = datetime.now()
        for session in db.list_sessions():
            if session.status == "active":
                exam = db.get_exam(session.exam_code)
                if exam:
                    elapsed = now - session.start_time
                    if elapsed > timedelta(minutes=exam.duration_minutes):
                        logger.warning(f"Session {session.session_id} exceeded duration ({exam.duration_minutes} min). Auto-submitting.")
                        self.submit_session(session.session_id)

# Singleton instance of Exam Management Agent Manager
exam_management_manager = ExamManagementAgentManager()
exam_management_agent = exam_management_manager.agent
