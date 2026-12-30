from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    # Hunter signup-link token from a GM-created game.
    invite_token: str | None = Field(default=None, max_length=256)
    # Global setup code that creates a game-master account.
    invite_code: str | None = Field(default=None, max_length=128)
    team_name: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    role: str
    created_at: datetime | None = None


class RegisterOut(BaseModel):
    user: UserOut
    access_token: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class InviteInfoOut(BaseModel):
    game_id: int
    game_title: str
    valid: bool = True


class GameCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    auto_approve_points: bool = True


class GameUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    auto_approve_points: bool | None = None


class GameOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str | None
    gm_id: int
    starts_at: datetime | None
    ends_at: datetime | None
    auto_approve_points: bool = True
    created_at: datetime | None
    is_owner: bool = False
    task_count: int = 0
    member_count: int = 0
    completed_count: int = 0  # for current user when a hunter


class InviteOut(BaseModel):
    game_id: int
    signup_token: str
    signup_path: str  # e.g. /join/<token>


class MemberOut(BaseModel):
    user_id: int
    name: str
    email: EmailStr
    team_name: str | None = None
    joined_at: datetime | None = None
    completed_count: int = 0
    points: int = 0


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    category: str = Field(default="general", max_length=80)
    tags: list[str] = Field(default_factory=list, max_length=20)
    location_name: str | None = Field(default=None, max_length=300)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    points: int = Field(default=100, ge=0, le=100000)
    radius_meters: float | None = Field(default=None, ge=0)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    category: str | None = Field(default=None, max_length=80)
    tags: list[str] | None = Field(default=None, max_length=20)
    location_name: str | None = Field(default=None, max_length=300)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    points: int | None = Field(default=None, ge=0, le=100000)
    radius_meters: float | None = Field(default=None, ge=0)


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    game_id: int
    title: str
    description: str | None
    category: str
    tags: list[str] = Field(default_factory=list)
    location_name: str | None
    latitude: float | None
    longitude: float | None
    points: int
    radius_meters: float | None
    created_at: datetime | None
    distance_meters: float | None = None  # to caller-supplied lat/lng, when given
    completed: bool = False
    submission_id: int | None = None


class SubmissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    game_id: int
    user_id: int
    user_name: str | None = None
    task_title: str | None = None
    photo_key: str
    photo_url: str = ""  # public URL when configured, else API-streaming path
    content_type: str
    size_bytes: int
    note: str | None
    exif_latitude: float | None
    exif_longitude: float | None
    exif_taken_at: datetime | None
    distance_meters: float | None
    task_radius_meters: float | None = None
    within_geofence: bool | None = None  # None when radius or EXIF distance unknown
    created_at: datetime | None
    updated_at: datetime | None = None
    verified_at: datetime | None = None
    verified_by: int | None = None


class LeaderboardEntry(BaseModel):
    user_id: int
    name: str
    team_name: str | None = None
    completed_count: int
    points: int
