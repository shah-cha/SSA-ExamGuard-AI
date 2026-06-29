import base64
import binascii
import logging
from typing import Optional

import numpy as np

logger = logging.getLogger("ExamGuardAI.Vision")

# ==============================================================================
# Optional Dependencies
# ==============================================================================

OPENCV_AVAILABLE = False
MEDIAPIPE_AVAILABLE = False

try:
    import cv2
    OPENCV_AVAILABLE = True
except ImportError:
    logger.warning("OpenCV not installed. Vision engine running in fallback mode.")

try:
    import mediapipe as mp
    MEDIAPIPE_AVAILABLE = True
except ImportError:
    logger.warning("MediaPipe not installed. Face detection disabled.")


# ==============================================================================
# Vision Engine
# ==============================================================================

class VisionEngine:

    def __init__(self):
        self.face_mesh = None

        if MEDIAPIPE_AVAILABLE:
            try:
                self.face_mesh = mp.solutions.face_mesh.FaceMesh(
                    max_num_faces=3,
                    refine_landmarks=True,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5,
                )

                logger.info("MediaPipe FaceMesh initialized.")

            except Exception:
                logger.exception("Unable to initialize MediaPipe FaceMesh.")

    # --------------------------------------------------------------------------
    # Image Decoder
    # --------------------------------------------------------------------------

    def decode_base64_image(self, base64_str: str) -> Optional[np.ndarray]:
        """
        Converts a Base64 image string into an OpenCV image.

        Returns:
            numpy.ndarray if successful
            None if decoding fails
        """

        try:

            if "," in base64_str:
                base64_str = base64_str.split(",", 1)[1]

            img_bytes = base64.b64decode(base64_str)

        except (ValueError, binascii.Error):
            logger.warning("Received invalid Base64 image.")
            return None

        try:

            buffer = np.frombuffer(img_bytes, dtype=np.uint8)

            if not OPENCV_AVAILABLE:
                return np.zeros((480, 640, 3), dtype=np.uint8)

            image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)

            if image is None:
                logger.warning("OpenCV failed to decode image.")
                return None

            return image

        except Exception:
            logger.exception("Unexpected error while decoding image.")
            return None

    # --------------------------------------------------------------------------
    # Frame Analysis
    # --------------------------------------------------------------------------

    def analyze_frame(self, base64_frame: str):

        result = {
            "face_count": 0,
            "face_missing": False,
            "multiple_faces": False,
            "head_turned": False,
            "low_light": False,
            "camera_obstructed": False,
            "brightness": 127.0,
            "contrast_std": 60.0,
            "gaze_ratio": 1.0,
            "error": None,
        }

        image = self.decode_base64_image(base64_frame)

        if image is None:
            result["face_missing"] = True
            result["error"] = "Unable to decode incoming frame."
            return result

        try:

            if OPENCV_AVAILABLE:

                gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

                brightness = float(np.mean(gray))
                contrast = float(np.std(gray))

            else:

                brightness = 120.0
                contrast = 50.0

            result["brightness"] = brightness
            result["contrast_std"] = contrast

            if brightness < 40:
                result["low_light"] = True

            if contrast < 12:
                result["camera_obstructed"] = True
                result["face_missing"] = True
                return result
                            # ------------------------------------------------------------------
            # Face Detection using MediaPipe
            # ------------------------------------------------------------------

            if MEDIAPIPE_AVAILABLE and OPENCV_AVAILABLE and self.face_mesh:

                rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
                mp_result = self.face_mesh.process(rgb)

                if mp_result.multi_face_landmarks:

                    faces = mp_result.multi_face_landmarks
                    face_count = len(faces)

                    result["face_count"] = face_count

                    if face_count > 1:
                        result["multiple_faces"] = True

                    # ----------------------------------------------------------
                    # Head Turn Detection
                    # ----------------------------------------------------------

                    landmarks = faces[0].landmark

                    nose = landmarks[1]
                    left_eye = landmarks[33]
                    right_eye = landmarks[263]

                    left_distance = abs(nose.x - left_eye.x)
                    right_distance = abs(nose.x - right_eye.x)

                    if right_distance > 0:
                        ratio = left_distance / right_distance
                    else:
                        ratio = 1.0

                    result["gaze_ratio"] = ratio

                    if ratio < 0.45 or ratio > 2.2:
                        result["head_turned"] = True

                else:
                    result["face_missing"] = True

            # ------------------------------------------------------------------
            # Fallback Mode (No MediaPipe/OpenCV)
            # ------------------------------------------------------------------

            else:

                # Allow backend testing without CV libraries.

                if len(base64_frame) > 1000:
                    result["face_count"] = 1
                else:
                    result["face_missing"] = True

        except Exception as exc:

            logger.exception("Vision pipeline failed.")

            result["error"] = str(exc)
            result["face_missing"] = True

        return result


# ==============================================================================
# Singleton Vision Engine
# ==============================================================================

vision_engine = VisionEngine()