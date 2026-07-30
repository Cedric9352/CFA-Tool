use cfa_tool_lib::ai::{
    parse_answer_question_result, parse_daily_focus_result, parse_verification_result,
};
use cfa_tool_lib::models::{Citation, NotesSource};
use serde_json::json;

fn sources() -> Vec<NotesSource> {
    vec![NotesSource {
        citation: Citation {
            path: "ethics.md".into(),
            heading: Some("Duty".into()),
            block_id: Some("duty-1".into()),
        },
        content: "The note's conclusion.\n\n$V_E$\n\n$V_E-P=(V-P)+(V_E-V)$".into(),
    }]
}

#[test]
fn parses_separated_notes_and_external_assessments() {
    let source = sources();
    let result = parse_verification_result(
        json!({
            "notes_assessment": "The notes support the answer.",
            "external_assessment": "External-knowledge assessment: the answer is also correct under general standards.",
            "verdict": "correct",
            "citations": [source[0].citation.clone()]
        }),
        &source,
    )
    .unwrap();
    assert!(result.notes_assessment.contains("notes"));
    assert!(result.external_assessment.contains("External-knowledge"));
}

#[test]
fn parses_assistant_answers_and_ten_daily_focus_items() {
    let source = sources();
    let answer = parse_answer_question_result(
        json!({
            "verdict": "mixed",
            "notes_answer": "The notes support part of the answer.",
            "llm_supplement": "External CFA curriculum supplement.",
            "citations": [source[0].citation.clone()]
        }),
        &source,
    )
    .unwrap();
    assert_eq!(answer.verdict, "mixed");

    let items = (0..10)
        .map(|index| {
            json!({
                "title": format!("Point {}", index + 1),
                "summary": "Review this point.",
                "citations": [source[0].citation.clone()]
            })
        })
        .collect::<Vec<_>>();
    let daily = parse_daily_focus_result(
        json!({ "date": "2026-07-29", "items": items }),
        "2026-07-29",
        &source,
    )
    .unwrap();
    assert_eq!(daily.items.len(), 10);
}

#[test]
fn accepts_verbatim_daily_focus_formulas_and_rejects_changed_scripts() {
    let source = sources();
    let items_with_summary = |summary: &str| {
        (0..10)
            .map(|index| {
                json!({
                    "title": format!("Point {}", index + 1),
                    "summary": summary,
                    "citations": [source[0].citation.clone()]
                })
            })
            .collect::<Vec<_>>()
    };

    parse_daily_focus_result(
        json!({
            "date": "2026-07-29",
            "items": items_with_summary("Review $ V_E-P=(V-P)+(V_E-V) $.")
        }),
        "2026-07-29",
        &source,
    )
    .unwrap();

    let error = parse_daily_focus_result(
        json!({
            "date": "2026-07-29",
            "items": items_with_summary("Review $V^E-P=(V-P)+(V^E-V)$.")
        }),
        "2026-07-29",
        &source,
    )
    .unwrap_err();
    assert!(error
        .to_string()
        .contains("daily focus formula is not present verbatim"));
}

#[test]
fn rejects_unknown_fields_and_non_source_citations() {
    let source = sources();
    assert!(parse_verification_result(
        json!({
            "notes_assessment": "notes",
            "external_assessment": "external",
            "verdict": "correct",
            "citations": [],
            "explanation": "legacy field"
        }),
        &source,
    )
    .is_err());
    assert!(parse_verification_result(
        json!({
            "notes_assessment": "notes",
            "external_assessment": "external",
            "verdict": "mixed",
            "citations": [{"path":"other.md","heading":null,"block_id":null}]
        }),
        &source,
    )
    .is_err());
    assert!(parse_verification_result(
        json!({
            "notes_assessment": "notes",
            "external_assessment": "External assessment incorrectly cites ethics.md.",
            "verdict": "correct",
            "citations": []
        }),
        &source,
    )
    .is_err());
}
