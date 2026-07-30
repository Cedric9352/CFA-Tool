use crate::error::{AppError, AppResult};
use crate::models::{CorrectionAction, CorrectionState};

pub fn transition(
    state: &CorrectionState,
    action: &CorrectionAction,
) -> AppResult<CorrectionState> {
    match (state, action) {
        (CorrectionState::Open, CorrectionAction::Accept) => Ok(CorrectionState::Accepted),
        (CorrectionState::Open, CorrectionAction::Reject) => Ok(CorrectionState::Rejected),
        (CorrectionState::Accepted | CorrectionState::Rejected, CorrectionAction::Reopen) => {
            Ok(CorrectionState::Open)
        }
        _ => Err(AppError::InvalidTransition(format!(
            "cannot {:?} a {} correction",
            action,
            state.as_str()
        ))),
    }
}
