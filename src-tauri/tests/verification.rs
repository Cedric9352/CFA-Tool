use cfa_tool_lib::ai::{
    parse_answer_question_result, parse_daily_focus_result, parse_verification_result,
};
use cfa_tool_lib::models::{Citation, DailyFocusItem, DailyFocusResult, NotesSource};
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
            "notes_answer_zh": "笔记支持部分回答，其中 CFA technical terms 保留为 English。",
            "llm_supplement": "External CFA curriculum supplement.",
            "llm_supplement_zh": "模型补充 CFA curriculum knowledge。",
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
                "title_zh": format!("重点 {}", index + 1),
                "summary_zh": "复习这个 CFA knowledge point。",
                "citations": [source[0].citation.clone()]
            })
        })
        .collect::<Vec<_>>();
    let daily = parse_daily_focus_result(
        json!({ "date": "2026-07-29", "items": items }),
        "2026-07-29",
        &source,
        &[],
    )
    .unwrap();
    assert_eq!(daily.items.len(), 10);
}

#[test]
fn deserializes_legacy_daily_focus_without_chinese_fields() {
    let legacy: DailyFocusResult = serde_json::from_value(json!({
        "date": "2026-07-28",
        "items": [{
            "title": "Duration",
            "summary": "Review duration.",
            "citations": []
        }]
    }))
    .unwrap();

    assert_eq!(legacy.items[0].title_zh, "");
    assert_eq!(legacy.items[0].summary_zh, "");
}

#[test]
fn rejects_repeated_daily_focus_titles_within_batch_and_recent_history() {
    let source = sources();
    let items = |last_title: &str| {
        (0..10)
            .map(|index| {
                json!({
                    "title": if index == 9 { last_title.to_string() } else { format!("Point {}", index + 1) },
                    "summary": "Review this point.",
                    "title_zh": format!("重点 {}", index + 1),
                    "summary_zh": "复习这个 CFA knowledge point。",
                    "citations": [source[0].citation.clone()]
                })
            })
            .collect::<Vec<_>>()
    };

    let batch_error = parse_daily_focus_result(
        json!({ "date": "2026-07-30", "items": items("Point 1") }),
        "2026-07-30",
        &source,
        &[],
    )
    .unwrap_err();
    assert!(batch_error.to_string().contains("repeated title"));

    let history = vec![DailyFocusResult {
        date: "2026-07-29".into(),
        items: vec![DailyFocusItem {
            title: "Point 10".into(),
            summary: "Previously reviewed.".into(),
            title_zh: "重点 10".into(),
            summary_zh: "之前复习过。".into(),
            citations: vec![source[0].citation.clone()],
        }],
    }];
    let history_error = parse_daily_focus_result(
        json!({ "date": "2026-07-30", "items": items(" POINT-10 ") }),
        "2026-07-30",
        &source,
        &history,
    )
    .unwrap_err();
    assert!(history_error.to_string().contains("recent review point"));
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
                    "title_zh": format!("重点 {}", index + 1),
                    "summary_zh": summary,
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
        &[],
    )
    .unwrap();

    let error = parse_daily_focus_result(
        json!({
            "date": "2026-07-29",
            "items": items_with_summary("Review $V^E-P=(V-P)+(V^E-V)$.")
        }),
        "2026-07-29",
        &source,
        &[],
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
