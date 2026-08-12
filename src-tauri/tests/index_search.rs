use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{AddRepositoryInput, SearchInput};
use tempfile::tempdir;

#[test]
fn incrementally_indexes_searches_with_location_updates_and_deletes() {
    let notes = tempdir().unwrap();
    std::fs::write(
        notes.path().join("ethics.md"),
        "# Ethics\n\n## Fiduciary Duty\n受托责任要求忠诚、谨慎。 ^duty-1\n\n## Independence\n独立客观原则。 ^independence-1",
    )
    .unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "test".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    let first = database.index_repository(repository.id).unwrap();
    assert_eq!((first.added, first.updated, first.deleted), (1, 0, 0));
    let documents = database.list_documents(repository.id).unwrap();
    assert_eq!(documents.len(), 1);
    assert_eq!(documents[0].relative_path, "ethics.md");
    assert_eq!(documents[0].title, "Ethics");
    let hits = database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "受托责任".into(),
            limit: None,
        })
        .unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].relative_path, "ethics.md");
    assert_eq!(hits[0].heading.as_deref(), Some("Fiduciary Duty"));
    assert_eq!(hits[0].block_id.as_deref(), Some("duty-1"));
    let heading_hits = database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "Fiduciary Duty".into(),
            limit: None,
        })
        .unwrap();
    assert_eq!(heading_hits[0].heading.as_deref(), Some("Fiduciary Duty"));
    assert_eq!(heading_hits[0].block_id.as_deref(), Some("duty-1"));
    let assistant_sources = database
        .retrieve_sources(repository.id, "unknown Fiduciary", 8)
        .unwrap();
    assert_eq!(assistant_sources.len(), 1);
    assert_eq!(
        assistant_sources[0].citation.heading.as_deref(),
        Some("Fiduciary Duty")
    );

    let second = database.index_repository(repository.id).unwrap();
    assert_eq!(second.unchanged, 1);

    std::fs::write(
        notes.path().join("ethics.md"),
        "# Ethics Updated\n\n## Professional Conduct\n专业操守要求独立客观。 ^conduct-2",
    )
    .unwrap();
    let third = database.index_repository(repository.id).unwrap();
    assert_eq!(third.updated, 1);
    let updated_hits = database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "独立客观".into(),
            limit: Some(10),
        })
        .unwrap();
    assert_eq!(updated_hits[0].title, "Ethics Updated");
    assert_eq!(
        updated_hits[0].heading.as_deref(),
        Some("Professional Conduct")
    );
    assert_eq!(updated_hits[0].block_id.as_deref(), Some("conduct-2"));

    std::fs::remove_file(notes.path().join("ethics.md")).unwrap();
    let fourth = database.index_repository(repository.id).unwrap();
    assert_eq!(fourth.deleted, 1);
    assert!(database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "独立客观".into(),
            limit: None,
        })
        .unwrap()
        .is_empty());
}

#[test]
fn indexes_an_obsidian_image_block_id_without_whitespace() {
    let notes = tempdir().unwrap();
    std::fs::write(
        notes.path().join("economics.md"),
        "# Economics\n\n## Production function\n![[pic_ec_cobb-douglas_mean1.png|291]]^8484ea\n\nTechnology shifts the production function upward.",
    )
    .unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "test".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    database.index_repository(repository.id).unwrap();
    let hits = database
        .search(SearchInput {
            repository_id: Some(repository.id),
            query: "cobb douglas".into(),
            limit: None,
        })
        .unwrap();

    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].block_id.as_deref(), Some("8484ea"));
}
