from __future__ import annotations

import base64
import json
from decimal import Decimal
from typing import Any, Dict, List, Optional, Protocol, Sequence

import httpx
from pydantic import ValidationError

from app.core.config import get_settings
from app.core.logging import get_logger
from app.models.domain import Claim, ClaimQuery, CompletenessFinding, CoverageEvaluation
from app.schemas.claim import VoiceQueryResponse

logger = get_logger(__name__)

SUPPORTED_LANGUAGES: Dict[str, str] = {
    "en": "en-IN",
    "hi": "hi-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "es": "es-ES",
}

_DISCLAIMERS: Dict[str, str] = {
    "en": "Decision-support estimate only; not a final guarantee or medical advice.",
    "hi": "यह केवल प्रारंभिक निर्णय-सहायता अनुमान है; अंतिम गारंटी या चिकित्सा सलाह नहीं है।",
    "ta": "இது ஆரம்ப உதவி மதிப்பீடு மட்டுமே; இறுதி உத்தரவாதம் அல்லது மருத்துவ ஆலோசனை அல்ல.",
    "te": "ఇది ప్రాథమిక అంచనా మాత్రమే; తుది హామీ లేదా వైద్య సలహా కాదు.",
    "es": "Solo estimación preliminar de apoyo; no constituye garantía final ni consejo médico.",
}


def classify_voice_intent(query_text: str) -> str:
    q = query_text.lower()
    if any(k in q for k in ("missing", "document", "upload", "दस्तावेज़", "कागज़", "ஆவணம்", "పత్ర", "documento")):
        return "MISSING_DOCUMENTS"
    if any(k in q for k in ("delay", "why", "waiting", "pending", "देरी", "क्यों", "தாமதம்", "ఆలస్యం", "retraso")):
        return "DELAY_REASON"
    if any(k in q for k in ("pay", "cost", "rupee", "inr", "amount", "estimate", "खर्च", "भुगतान", "பணம்", "ఖర్చు", "costo", "pago")):
        return "COST_ESTIMATE"
    if any(k in q for k in ("cover", "clause", "policy", "rule", "exclude", "कवर", "पॉलिसी", "காப்பீடு", "పాలసీ", "cobertura", "póliza")):
        return "COVERAGE_BREAKDOWN"
    if any(k in q for k in ("next", "action", "step", "अगला", "कदम", "அடுத்த", "తదుపరి", "siguiente")):
        return "NEXT_STEP"
    return "STATUS_CHECK"


class VoiceAgent(Protocol):
    provider_name: str

    def answer_claim_query(
        self,
        *,
        claim: Claim,
        evaluations: Sequence[CoverageEvaluation],
        completeness: Sequence[CompletenessFinding],
        queries: Sequence[ClaimQuery],
        query_text: str,
        language: str,
        audio_bytes: Optional[bytes] = None,
        audio_mime: Optional[str] = None,
    ) -> VoiceQueryResponse:
        ...


class MockMultilingualVoiceAgent:
    """Deterministic multilingual voice Q&A agent grounded strictly in persisted claim facts."""

    provider_name = "mock-voice"

    def answer_claim_query(
        self,
        *,
        claim: Claim,
        evaluations: Sequence[CoverageEvaluation],
        completeness: Sequence[CompletenessFinding],
        queries: Sequence[ClaimQuery],
        query_text: str,
        language: str,
        audio_bytes: Optional[bytes] = None,
        audio_mime: Optional[str] = None,
    ) -> VoiceQueryResponse:
        lang = language.lower() if language.lower() in SUPPORTED_LANGUAGES else "en"
        tts_locale = SUPPORTED_LANGUAGES[lang]
        clean_q = (query_text or "").strip()
        if audio_bytes and (not clean_q or clean_q == "__AUDIO_RECORDING__"):
            kb = round(len(audio_bytes) / 1024.0, 1)
            transcript = f"Voice recording ({kb} KB, {audio_mime or 'audio/webm'})"
            intent = "STATUS_CHECK"
        else:
            transcript = clean_q or "What is my claim status?"
            intent = classify_voice_intent(transcript)

        insurer_pay = str(claim.estimated_insurer_pay or Decimal("0.00"))
        patient_pay = str(claim.estimated_patient_pay or claim.claimed_amount or Decimal("0.00"))
        missing_items = [c.missing_item for c in completeness if not c.is_complete]
        flagged_cov = [c for c in evaluations if c.result in {"FAIL", "WARNING", "UNKNOWN"}]
        passed_cov = [c for c in evaluations if c.result == "PASS"]
        cited_clauses = list(dict.fromkeys(c.clause_id for c in (flagged_cov or passed_cov)))[:5]
        open_queries = [q.question for q in queries if q.status == "OPEN"]

        answer = self._render_localized_answer(
            lang=lang,
            intent=intent,
            claim=claim,
            insurer_pay=insurer_pay,
            patient_pay=patient_pay,
            missing_items=missing_items,
            flagged_cov=flagged_cov,
            passed_cov=passed_cov,
            open_queries=open_queries,
        )

        return VoiceQueryResponse(
            claim_id=claim.id,
            claim_number=claim.claim_number,
            transcript=transcript,
            language=lang,
            tts_locale=tts_locale,
            intent=intent,
            answer_text=answer,
            cited_clauses=cited_clauses,
            provider_name=self.provider_name,
            disclaimer=_DISCLAIMERS[lang],
        )

    def _render_localized_answer(
        self,
        *,
        lang: str,
        intent: str,
        claim: Claim,
        insurer_pay: str,
        patient_pay: str,
        missing_items: List[str],
        flagged_cov: Sequence[CoverageEvaluation],
        passed_cov: Sequence[CoverageEvaluation],
        open_queries: List[str],
    ) -> str:
        status_label = claim.status.replace("_", " ")
        missing_str = ", ".join(missing_items) if missing_items else "None"
        delay_str = claim.delay_reason or "Standard review queue processing"
        cov_notes = "; ".join(f"{c.rule_name} ({c.result}, {c.clause_id})" for c in flagged_cov[:3])
        cov_pass = ", ".join(c.rule_name for c in passed_cov[:3])

        if lang == "hi":
            if intent == "MISSING_DOCUMENTS":
                return (
                    f"दावा {claim.claim_number} की स्थिति {status_label} है। "
                    f"लंबित दस्तावेज़: {missing_str}। अगला कदम: {claim.pending_action}।"
                )
            if intent == "COST_ESTIMATE":
                return (
                    f"दावा {claim.claim_number} के लिए अनुमानित बीमा भुगतान INR {insurer_pay} "
                    f"और अनुमानित रोगी हिस्सा INR {patient_pay} है।"
                )
            if intent == "COVERAGE_BREAKDOWN":
                return (
                    f"पॉलिसी नियम जांच: स्वीकृत नियम ({cov_pass or 'जांच जारी'})। "
                    f"ध्यान देने योग्य नियम: {cov_notes or 'कोई अवरोध नहीं'}।"
                )
            if intent == "DELAY_REASON":
                return f"दावा {claim.claim_number} का वर्तमान कारण: {delay_str}। लंबित कार्रवाई: {claim.pending_action}।"
            return (
                f"आपका कैशलेस दावा {claim.claim_number} वर्तमान में {status_label} स्थिति में है। "
                f"अनुमानित बीमा हिस्सा INR {insurer_pay} और रोगी हिस्सा INR {patient_pay} है। "
                f"लंबित दस्तावेज़: {missing_str}।"
            )

        if lang == "ta":
            if intent == "MISSING_DOCUMENTS":
                return f"கோரிக்கை {claim.claim_number} நிலை {status_label}. தேவையான ஆவணங்கள்: {missing_str}."
            if intent == "COST_ESTIMATE":
                return f"கோரிக்கை {claim.claim_number} மதிப்பீடு: காப்பீட்டு பங்கு INR {insurer_pay}, நோயாளி பங்கு INR {patient_pay}."
            if intent == "COVERAGE_BREAKDOWN":
                return f"பாலிசி விதிகள்: {cov_notes or cov_pass or 'சரிபார்ப்பு நடைபெறுகிறது'}."
            return (
                f"உங்கள் கோரிக்கை {claim.claim_number} தற்போது {status_label} நிலையில் உள்ளது. "
                f"காப்பீட்டு மதிப்பீடு INR {insurer_pay}, அடுத்த செயல்: {claim.pending_action}."
            )

        if lang == "te":
            if intent == "MISSING_DOCUMENTS":
                return f"క్లెయిమ్ {claim.claim_number} స్థితి {status_label}. అవసరమైన పత్రాలు: {missing_str}."
            if intent == "COST_ESTIMATE":
                return f"క్లెయిమ్ {claim.claim_number} అంచనా: బీమా వాటా INR {insurer_pay}, రోగి వాటా INR {patient_pay}."
            if intent == "COVERAGE_BREAKDOWN":
                return f"పాలసీ నియమాల పరిశీలన: {cov_notes or cov_pass or 'పరిశీలనలో ఉంది'}."
            return (
                f"మీ క్లెయిమ్ {claim.claim_number} ప్రస్తుతం {status_label} స్థితిలో ఉంది. "
                f"బీమా అంచనా INR {insurer_pay}, తదుపరి చర్య: {claim.pending_action}."
            )

        if lang == "es":
            if intent == "MISSING_DOCUMENTS":
                return f"El reclamo {claim.claim_number} está en estado {status_label}. Documentos faltantes: {missing_str}."
            if intent == "COST_ESTIMATE":
                return f"Estimación para {claim.claim_number}: aseguradora INR {insurer_pay}, paciente INR {patient_pay}."
            if intent == "COVERAGE_BREAKDOWN":
                return f"Evaluación de póliza: {cov_notes or cov_pass or 'En revisión'}."
            return (
                f"Su reclamo {claim.claim_number} está en estado {status_label}. "
                f"Contribución estimada de la aseguradora: INR {insurer_pay}. Siguiente paso: {claim.pending_action}."
            )

        # English (default)
        if intent == "MISSING_DOCUMENTS":
            return (
                f"Claim {claim.claim_number} is {status_label}. Missing items: {missing_str}. "
                f"Open queries: {len(open_queries)}. Next action: {claim.pending_action}."
            )
        if intent == "COST_ESTIMATE":
            return (
                f"For claim {claim.claim_number} (claimed INR {claim.claimed_amount}), estimated insurer share is "
                f"INR {insurer_pay} and estimated patient responsibility is INR {patient_pay}."
            )
        if intent == "COVERAGE_BREAKDOWN":
            return (
                f"Policy coverage check for {claim.claim_number}: Passed rules ({cov_pass or 'None yet'}). "
                f"Flagged/review rules: {cov_notes or 'No exclusions or sub-limit warnings triggered'}."
            )
        if intent == "DELAY_REASON":
            return f"Claim {claim.claim_number} signal: {delay_str}. Pending action: {claim.pending_action}."
        if intent == "NEXT_STEP":
            return f"Next expected step for {claim.claim_number}: {claim.pending_action}."

        return (
            f"Claim {claim.claim_number} is currently {status_label}. "
            f"Estimated insurer contribution is INR {insurer_pay} and patient share is INR {patient_pay}. "
            f"Missing documents: {missing_str}. Pending action: {claim.pending_action}."
        )


class GeminiVoiceAgent:
    """Optional Gemini multilingual voice/audio agent strictly grounded in deterministic claim facts."""

    provider_name = "gemini-voice"

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        self.api_key = api_key
        self.model = model
        self._fallback = MockMultilingualVoiceAgent()

    def answer_claim_query(
        self,
        *,
        claim: Claim,
        evaluations: Sequence[CoverageEvaluation],
        completeness: Sequence[CompletenessFinding],
        queries: Sequence[ClaimQuery],
        query_text: str,
        language: str,
        audio_bytes: Optional[bytes] = None,
        audio_mime: Optional[str] = None,
    ) -> VoiceQueryResponse:
        base_resp = self._fallback.answer_claim_query(
            claim=claim,
            evaluations=evaluations,
            completeness=completeness,
            queries=queries,
            query_text=query_text,
            language=language,
        )
        if not self.api_key:
            return base_resp

        facts_payload: Dict[str, Any] = {
            "claim_number": claim.claim_number,
            "status": claim.status,
            "claimed_amount": str(claim.claimed_amount),
            "estimated_insurer_pay": str(claim.estimated_insurer_pay or Decimal("0.00")),
            "estimated_patient_pay": str(claim.estimated_patient_pay or claim.claimed_amount),
            "pending_action": claim.pending_action,
            "delay_reason": claim.delay_reason,
            "missing_items": [c.missing_item for c in completeness if not c.is_complete],
            "coverage": [
                {"rule": e.rule_name, "result": e.result, "clause_id": e.clause_id, "explanation": e.explanation}
                for e in evaluations
            ],
        }
        lang = language.lower() if language.lower() in SUPPORTED_LANGUAGES else "en"
        system_instruction = (
            f"You are a multilingual healthcare claim status voice assistant responding in language '{lang}'. "
            "Answer ONLY using the provided JSON facts. Do NOT invent amounts, dates, or clauses, and do NOT give medical advice. "
            "Return JSON: {transcript, intent, answer_text, cited_clauses}."
        )
        parts: List[Dict[str, Any]] = [
            {"text": f"Claim facts JSON:\n{json.dumps(facts_payload)}\n\nUser query text: {query_text}"}
        ]
        if audio_bytes and audio_mime:
            parts.append(
                {"inlineData": {"mimeType": audio_mime, "data": base64.b64encode(audio_bytes).decode("ascii")}}
            )

        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{self.model}:generateContent?key={self.api_key}"
            )
            body = {
                "systemInstruction": {"parts": [{"text": system_instruction}]},
                "contents": [{"parts": parts}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
            }
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(url, json=body)
                resp.raise_for_status()
                raw_json = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(raw_json)
                return VoiceQueryResponse.model_validate(
                    {
                        **base_resp.model_dump(),
                        "transcript": str(parsed.get("transcript", base_resp.transcript)),
                        "intent": str(parsed.get("intent", base_resp.intent)),
                        "answer_text": str(parsed.get("answer_text", base_resp.answer_text)),
                        "cited_clauses": parsed.get("cited_clauses", base_resp.cited_clauses),
                        "provider_name": self.provider_name,
                    }
                )
        except (httpx.HTTPError, KeyError, json.JSONDecodeError, ValidationError) as exc:
            logger.warning(
                "Gemini voice query failed, using deterministic fallback",
                extra={"extra_fields": {"error": str(exc)}},
            )
            return base_resp


def get_voice_agent() -> VoiceAgent:
    settings = get_settings()
    use_gemini = (
        settings.voice_provider.lower() == "gemini"
        or settings.ai_provider.lower() == "gemini"
    )
    if use_gemini and settings.gemini_api_key:
        return GeminiVoiceAgent(api_key=settings.gemini_api_key, model=settings.gemini_model)
    return MockMultilingualVoiceAgent()
