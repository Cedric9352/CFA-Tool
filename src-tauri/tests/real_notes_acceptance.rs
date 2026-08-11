use cfa_tool_lib::db::Database;
use cfa_tool_lib::markdown::parse_markdown;
use cfa_tool_lib::models::{AddRepositoryInput, SearchInput};
use std::path::{Path, PathBuf};
use tempfile::tempdir;

fn markdown_snapshot(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut snapshot = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(directory) = pending.pop() {
        for entry in std::fs::read_dir(directory).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                pending.push(path);
            } else if path.extension().is_some_and(|extension| extension == "md") {
                snapshot.push((path.clone(), std::fs::read(path).unwrap()));
            }
        }
    }
    snapshot.sort_by(|left, right| left.0.cmp(&right.0));
    snapshot
}

#[test]
#[ignore = "requires CFA_NOTES_PATH and intentionally indexes a real read-only notes repository"]
fn indexes_reads_renders_and_searches_real_notes_without_writing_them() {
    let notes_path = std::env::var_os("CFA_NOTES_PATH")
        .map(PathBuf::from)
        .expect("set CFA_NOTES_PATH to the real notes repository root");
    let before = markdown_snapshot(&notes_path);
    let marker_count: usize = before
        .iter()
        .filter_map(|(path, content)| {
            path.strip_prefix(&notes_path)
                .ok()
                .and_then(|relative| relative.to_str())
                .filter(|relative| relative.replace('\\', "/").starts_with("CFA L2/"))
                .map(|_| {
                    String::from_utf8_lossy(content)
                        .matches("<!-- cfa-formula -->")
                        .count()
                })
        })
        .sum();
    let data_dir = tempdir().unwrap();
    let database = Database::open(data_dir.path().join("acceptance.sqlite3")).unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "real-notes-acceptance".into(),
            path: notes_path.to_string_lossy().into_owned(),
        })
        .unwrap();

    let report = database.index_repository(repository.id).unwrap();
    assert!(report.scanned > 0, "expected real Markdown notes");
    assert_eq!(report.added, report.scanned);
    let documents = database.list_documents(repository.id).unwrap();
    let level_two_documents = documents
        .iter()
        .filter(|document| {
            document.relative_path.starts_with("CFA L2/")
                && document.relative_path.matches('/').count() == 1
        })
        .count();
    assert_eq!(level_two_documents, 10, "expected ten CFA L2 subject notes");

    let hits = database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "heteroskedasticity".into(),
            limit: Some(10),
        })
        .unwrap();
    let hit = hits
        .first()
        .expect("expected a real search hit for heteroskedasticity");
    let document = database
        .read_document(repository.id, &hit.relative_path)
        .unwrap();
    assert!(document
        .content
        .to_lowercase()
        .contains("heteroskedasticity"));

    let parsed = parse_markdown(&document.content);
    assert_eq!(
        parsed.normalized,
        document.content.replace("\r\n", "\n").replace('\r', "\n")
    );
    assert!(
        !parsed.highlights.is_empty(),
        "expected the real document to exercise Obsidian highlights"
    );

    let equity = database
        .read_document(repository.id, "CFA L2/Equity Investments.md")
        .unwrap();
    assert!(equity.content.contains("cfa-practice-pack"));
    let parsed_equity = parse_markdown(&equity.content);
    let image = parsed_equity
        .embeds
        .iter()
        .find(|embed| embed.target.path.to_ascii_lowercase().ends_with(".png"))
        .expect("expected Equity Investments to reference an embedded image");
    let relative_path = database
        .resolve_attachment(repository.id, &equity.relative_path, &image.target.path)
        .unwrap();
    let attachment = database
        .read_attachment(repository.id, &relative_path)
        .unwrap();
    assert!(attachment.mime.starts_with("image/"));
    assert!(attachment.size > 0);

    let assistant_sources = database
        .retrieve_sources(repository.id, "dividend discount model", 8)
        .unwrap();
    assert!(!assistant_sources.is_empty());
    let daily_sources = database
        .daily_focus_sources(repository.id, "CFA L2", 30)
        .unwrap();
    assert!(!daily_sources.is_empty());
    assert!(daily_sources
        .iter()
        .all(|source| source.citation.path.starts_with("CFA L2/")));

    let formulas = database.list_formulas(repository.id, "CFA L2").unwrap();
    assert_eq!(
        formulas.len(),
        marker_count,
        "expected one formula entry per marker"
    );
    assert_eq!(marker_count, 314, "unexpected real-notes marker baseline");
    assert!(formulas.iter().all(|formula| {
        formula.relative_path.starts_with("CFA L2/")
            && !formula.source_markdown.contains("<!-- cfa-formula -->")
    }));
    assert_eq!(
        markdown_snapshot(&notes_path),
        before,
        "indexing must not modify notes"
    );
}
