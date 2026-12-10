from pydantic import BaseModel, EmailStr, model_validator

class SellerRegisterRequest(BaseModel):
    last_name: str
    first_name: str
    patronymic: str | None = None
    name_organization: str
    description_organization: str | None = None
    address_organization: str
    phone: str
    email: EmailStr
    # Legacy payloads without wants_* are treated as seller=True, autoservice=False
    wants_seller: bool = True
    wants_autoservice: bool = False

    @model_validator(mode="after")
    def _exactly_one_direction(self):
        if bool(self.wants_seller) == bool(self.wants_autoservice):
            raise ValueError("Выберите одно направление: продавец или автосервис")
        return self

class SellerRegisterResponse(BaseModel):
    msg: str
