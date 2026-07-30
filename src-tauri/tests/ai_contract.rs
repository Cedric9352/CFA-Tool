use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use cfa_tool_lib::ai::{
    build_chat_payload, build_connection_test_payload, build_multimodal_content,
    validate_question_images,
};
use cfa_tool_lib::models::{
    AiConfig, AnswerQuestionInput, AssistantRequestKind, QuestionImage, ReasoningEffort,
};
use serde_json::{json, Value};

fn config(reasoning_effort: ReasoningEffort) -> AiConfig {
    AiConfig {
        base_url: "https://api.example.com/v1".into(),
        model: "test-model".into(),
        reasoning_effort,
    }
}

fn png_image() -> QuestionImage {
    QuestionImage {
        name: "question.png".into(),
        mime: "image/png".into(),
        data_base64: BASE64_STANDARD.encode([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]),
    }
}

#[test]
fn ai_config_defaults_reasoning_effort_to_medium() {
    let config: AiConfig = serde_json::from_value(json!({
        "base_url": "https://api.example.com/v1",
        "model": "test-model"
    }))
    .unwrap();
    assert_eq!(config.reasoning_effort, ReasoningEffort::Medium);

    let input: AnswerQuestionInput = serde_json::from_value(json!({
        "repository_id": 1,
        "config": {
            "base_url": "https://api.example.com/v1",
            "model": "test-model"
        },
        "kind": "question",
        "text": "duration"
    }))
    .unwrap();
    assert!(input.images.is_empty());
}

#[test]
fn serializes_every_reasoning_effort_without_downgrade() {
    for (effort, expected) in [
        (ReasoningEffort::Low, "low"),
        (ReasoningEffort::Medium, "medium"),
        (ReasoningEffort::High, "high"),
        (ReasoningEffort::Xhigh, "xhigh"),
        (ReasoningEffort::Max, "max"),
    ] {
        let payload =
            build_chat_payload(&config(effort), "system", Value::String("user".into())).unwrap();
        assert_eq!(payload["reasoning_effort"], expected);
        assert_eq!(payload["messages"][1]["content"], "user");

        let connection = build_connection_test_payload(&config(effort)).unwrap();
        assert_eq!(connection["reasoning_effort"], expected);
        assert_eq!(connection["max_tokens"], 8);
        assert!(connection.get("response_format").is_none());
    }
}

#[test]
fn validates_images_and_builds_multimodal_content() {
    let image = png_image();
    validate_question_images(std::slice::from_ref(&image)).unwrap();
    let content = build_multimodal_content("Read the question", &[image]).unwrap();
    assert_eq!(
        content[0],
        json!({"type": "text", "text": "Read the question"})
    );
    assert_eq!(content[1]["type"], "image_url");
    assert!(content[1]["image_url"]["url"]
        .as_str()
        .unwrap()
        .starts_with("data:image/png;base64,"));
}

#[test]
fn rejects_invalid_image_count_base64_mime_signature_and_size() {
    let image = png_image();
    assert!(validate_question_images(&vec![image.clone(); 5]).is_err());

    let mut invalid_base64 = image.clone();
    invalid_base64.data_base64 = "not base64".into();
    assert!(validate_question_images(&[invalid_base64]).is_err());

    let mut unsupported_mime = image.clone();
    unsupported_mime.mime = "image/gif".into();
    assert!(validate_question_images(&[unsupported_mime]).is_err());

    let mut mismatched_mime = image;
    mismatched_mime.mime = "image/jpeg".into();
    assert!(validate_question_images(&[mismatched_mime]).is_err());

    let oversized = QuestionImage {
        name: "large.png".into(),
        mime: "image/png".into(),
        data_base64: BASE64_STANDARD.encode(vec![0; 5 * 1024 * 1024 + 1]),
    };
    assert!(validate_question_images(&[oversized]).is_err());
}

#[test]
fn answer_question_input_round_trips_images() {
    let input = AnswerQuestionInput {
        repository_id: 7,
        config: config(ReasoningEffort::High),
        kind: AssistantRequestKind::Exercise,
        text: String::new(),
        images: vec![png_image()],
    };
    let value = serde_json::to_value(&input).unwrap();
    assert_eq!(value["config"]["reasoning_effort"], "high");
    assert_eq!(value["images"][0]["name"], "question.png");
    assert_eq!(
        serde_json::from_value::<AnswerQuestionInput>(value).unwrap(),
        input
    );
}
