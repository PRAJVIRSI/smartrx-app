import os
from fastapi import FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field, model_validator

app = FastAPI(
    title="SmartRx Dispensing Validation API",
    version="1.0.0",
    description="REST API contract & rule validation service for SmartRx pharmacy workflow.",
)

EXPECTED_API_KEY = os.getenv("SMARTRX_API_KEY", "smartrx-qa-dev-key")
MAX_DAYS_SUPPLY = 100


class PrescriberPayload(BaseModel):
    doctor_name: str = Field(..., min_length=1)
    cpso_number: str = Field(..., min_length=3)
    phone: str = Field(..., min_length=7)
    clinic_address: str = Field(..., min_length=3)
    fax: str = Field(default="")


class DispensationRequest(BaseModel):
    patient_name: str = Field(..., min_length=1)
    drug_name: str = Field(..., min_length=1)
    sig_shorthand: str = Field(..., min_length=1)
    sig_translated: str = Field(..., min_length=1)
    prescribed_quantity: float = Field(..., gt=0)
    tx_quantity: float = Field(..., gt=0)
    days_supply: float = Field(..., gt=0, le=MAX_DAYS_SUPPLY)
    total_prescribed_qty: float = Field(..., gt=0)
    prescriber: PrescriberPayload

    @model_validator(mode="after")
    def validate_quantities(self) -> "DispensationRequest":
        if self.tx_quantity > self.prescribed_quantity:
            raise ValueError("tx_quantity cannot exceed prescribed_quantity")
        return self


class DispensationResponse(BaseModel):
    status: str
    validated: bool
    patient_name: str
    drug_name: str
    days_supply: float
    tx_quantity: float
    prescribed_quantity: float


def _verify_api_key(x_api_key: str | None) -> None:
    if not x_api_key or x_api_key != EXPECTED_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header",
        )


@app.get("/health")
def health_check() -> dict:
    return {"status": "ok", "service": "smartrx-api", "max_days_supply": MAX_DAYS_SUPPLY}


@app.post(
    "/api/v1/prescriptions/validate",
    response_model=DispensationResponse,
    status_code=status.HTTP_200_OK,
)
def validate_prescription(
    payload: DispensationRequest,
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> DispensationResponse:
    _verify_api_key(x_api_key)
    return DispensationResponse(
        status="ELIGIBLE_FOR_DV",
        validated=True,
        patient_name=payload.patient_name.strip(),
        drug_name=payload.drug_name.strip(),
        days_supply=payload.days_supply,
        tx_quantity=payload.tx_quantity,
        prescribed_quantity=payload.prescribed_quantity,
    )