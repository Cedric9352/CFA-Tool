use cfa_tool_lib::models::{CorrectionAction, CorrectionState};
use cfa_tool_lib::state_machine::transition;

#[test]
fn open_can_be_accepted_or_rejected() {
    assert_eq!(
        transition(&CorrectionState::Open, &CorrectionAction::Accept).unwrap(),
        CorrectionState::Accepted
    );
    assert_eq!(
        transition(&CorrectionState::Open, &CorrectionAction::Reject).unwrap(),
        CorrectionState::Rejected
    );
}

#[test]
fn terminal_states_can_only_reopen() {
    assert_eq!(
        transition(&CorrectionState::Accepted, &CorrectionAction::Reopen).unwrap(),
        CorrectionState::Open
    );
    assert_eq!(
        transition(&CorrectionState::Rejected, &CorrectionAction::Reopen).unwrap(),
        CorrectionState::Open
    );
    assert!(transition(&CorrectionState::Accepted, &CorrectionAction::Reject).is_err());
    assert!(transition(&CorrectionState::Rejected, &CorrectionAction::Accept).is_err());
    assert!(transition(&CorrectionState::Open, &CorrectionAction::Reopen).is_err());
}
