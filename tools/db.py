import threading
from typing import Dict, List, Optional
from datetime import datetime
from pydantic import BaseModel, Field

# ==============================================================================
# Pydantic Schemas for Storage & API
# ==============================================================================

class Question(BaseModel):
    id: int
    question_text: str
    options: List[str]
    correct_answers: List[str]  # Option values or indexes
    single_answer: bool = True
    marks: float = 1.0


class Exam(BaseModel):
    title: str
    exam_code: str
    duration_minutes: int
    created_by: str

    # Fixed mutable default
    questions: List[Question] = Field(default_factory=list)

    is_active: bool = True
    created_at: datetime = Field(default_factory=datetime.now)


class TelemetryEvent(BaseModel):
    timestamp: datetime = Field(default_factory=datetime.now)
    event_type: str
    severity: str
    details: str


class RiskVerdict(BaseModel):
    timestamp: datetime = Field(default_factory=datetime.now)
    risk_score: float
    risk_category: str
    reasoning: str


class ExamSession(BaseModel):
    session_id: str
    student_id: str
    exam_code: str

    start_time: datetime = Field(default_factory=datetime.now)
    end_time: Optional[datetime] = None

    status: str = "active"

    # Fixed mutable defaults
    answers: Dict[int, List[str]] = Field(default_factory=dict)
    violations: List[TelemetryEvent] = Field(default_factory=list)
    risk_reports: List[RiskVerdict] = Field(default_factory=list)

    score: Optional[float] = None


# ==============================================================================
# Thread-Safe In-Memory Database Store
# ==============================================================================

class DatabaseStore:
    _instance = None
    _instance_lock = threading.Lock()

    def __new__(cls, *args, **kwargs):
        with cls._instance_lock:
            if cls._instance is None:
                cls._instance = super().__new__(cls)
                cls._instance._init_db()
        return cls._instance

    def _init_db(self):
        self.exams: Dict[str, Exam] = {}
        self.sessions: Dict[str, ExamSession] = {}
        self.telemetry_history: Dict[str, List[TelemetryEvent]] = {}

        self.lock = threading.Lock()

    # --------------------------------------------------------------------------
    # Exam Management
    # --------------------------------------------------------------------------

    def create_exam(self, exam: Exam) -> Exam:
        with self.lock:
            self.exams[exam.exam_code] = exam
            return exam

    def get_exam(self, exam_code: str) -> Optional[Exam]:
        with self.lock:
            return self.exams.get(exam_code)

    def list_exams(self) -> List[Exam]:
        with self.lock:
            return list(self.exams.values())

    # --------------------------------------------------------------------------
    # Session Management
    # --------------------------------------------------------------------------

    def create_session(self, session: ExamSession) -> ExamSession:
        with self.lock:
            self.sessions[session.session_id] = session
            self.telemetry_history[session.session_id] = []
            return session

    def get_session(self, session_id: str) -> Optional[ExamSession]:
        with self.lock:
            return self.sessions.get(session_id)

    def list_sessions(self) -> List[ExamSession]:
        with self.lock:
            return list(self.sessions.values())
                # --------------------------------------------------------------------------
    # Telemetry
    # --------------------------------------------------------------------------

    def log_telemetry(self, session_id: str, event: TelemetryEvent):
        with self.lock:
            session = self.sessions.get(session_id)

            if session:
                session.violations.append(event)

            self.telemetry_history.setdefault(session_id, []).append(event)

    def get_telemetry(self, session_id: str) -> List[TelemetryEvent]:
        with self.lock:
            return list(self.telemetry_history.get(session_id, []))

    # --------------------------------------------------------------------------
    # Risk Reports
    # --------------------------------------------------------------------------

    def add_risk_report(self, session_id: str, verdict: RiskVerdict):
        with self.lock:
            session = self.sessions.get(session_id)

            if session:
                session.risk_reports.append(verdict)

    def get_latest_risk_report(self, session_id: str) -> Optional[RiskVerdict]:
        with self.lock:
            session = self.sessions.get(session_id)

            if session and session.risk_reports:
                return session.risk_reports[-1]

            return None


# ==============================================================================
# Singleton Database Instance
# ==============================================================================

db = DatabaseStore()