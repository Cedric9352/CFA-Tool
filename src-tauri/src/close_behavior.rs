use crate::models::CloseBehavior;
use std::sync::Mutex;

#[derive(Debug, Default)]
pub struct CloseBehaviorState {
    behavior: Mutex<CloseBehavior>,
}

impl CloseBehaviorState {
    pub fn get(&self) -> CloseBehavior {
        *self
            .behavior
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    pub fn set(&self, behavior: CloseBehavior) {
        *self
            .behavior
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = behavior;
    }
}
