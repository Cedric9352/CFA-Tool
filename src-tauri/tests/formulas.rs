use cfa_tool_lib::db::Database;
use cfa_tool_lib::formulas::extract_marked_formulas;
use cfa_tool_lib::models::AddRepositoryInput;
use tempfile::tempdir;

fn write_formula(notes: &tempfile::TempDir, relative_path: &str, body: &str) {
    let path = notes.path().join(relative_path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, body).unwrap();
}

fn add_indexed_repository(database: &Database, notes: &tempfile::TempDir) -> i64 {
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    database.index_repository(repository.id).unwrap();
    repository.id
}

#[test]
fn indexes_marked_formulas_with_heading_and_marker_index() {
    let notes = tempdir().unwrap();
    write_formula(
        &notes,
        "CFA L2/note.md",
        "# TVM\n\n## Compounding\n\n- <!-- cfa-formula -->\n  For a present value $PV$:\n\n  $$FV_N = PV(1+r)^N$$\n\n- Ordinary note.\n\n- $PV = FV_N/(1+r)^N$ <!-- cfa-formula -->\n\nUnmarked $x = 1$ stays out.\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);

    let formulas = database.list_formulas(repository_id, "CFA L2").unwrap();
    assert_eq!(formulas.len(), 2);
    assert_eq!(formulas[0].relative_path, "CFA L2/note.md");
    assert_eq!(formulas[0].marker_index, 0);
    assert_eq!(formulas[0].heading.as_deref(), Some("Compounding"));
    assert_eq!(
        formulas[0].source_markdown,
        "- <!-- cfa-formula -->\n  For a present value $PV$:\n\n  $$FV_N = PV(1+r)^N$$"
    );
    assert_eq!(formulas[0].ai_markdown, None);
    assert_eq!(formulas[1].marker_index, 1);
    assert_eq!(
        formulas[1].source_markdown,
        "- $PV = FV_N/(1+r)^N$ <!-- cfa-formula -->"
    );
    assert_eq!(formulas[1].heading.as_deref(), Some("Compounding"));
}

#[test]
fn nested_marked_item_is_merged_into_the_outer_parent() {
    let notes = tempdir().unwrap();
    write_formula(
        &notes,
        "CFA L2/note.md",
        "# Note\n\n- <!-- cfa-formula -->\n  Parent text.\n  - <!-- cfa-formula -->\n    Child text.\n  Parent tail.\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);

    let formulas = database.list_formulas(repository_id, "CFA L2").unwrap();
    assert_eq!(formulas.len(), 1);
    assert_eq!(
        formulas[0].source_markdown,
        "- <!-- cfa-formula -->\n  Parent text.\n  - <!-- cfa-formula -->\n    Child text.\n  Parent tail."
    );
}

#[test]
fn reindex_preserves_ai_enrichment_by_source_hash() {
    let notes = tempdir().unwrap();
    let document = notes.path().join("CFA L2").join("note.md");
    write_formula(
        &notes,
        "CFA L2/note.md",
        "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);

    let formula = &database.list_formulas(repository_id, "CFA L2").unwrap()[0];
    database
        .save_formula_ai(
            repository_id,
            "CFA L2",
            formula.id,
            "**FV** 终值公式说明。",
            "test-model",
        )
        .unwrap();

    // Touch the file without changing its content so the re-index runs.
    std::fs::write(
        &document,
        "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n",
    )
    .unwrap();
    database.index_repository(repository_id).unwrap();

    let formulas = database.list_formulas(repository_id, "CFA L2").unwrap();
    assert_eq!(formulas.len(), 1);
    assert_eq!(
        formulas[0].ai_markdown.as_deref(),
        Some("**FV** 终值公式说明。")
    );
    assert_eq!(formulas[0].ai_model.as_deref(), Some("test-model"));
    assert!(formulas[0].enriched_at.is_some());
    assert!(database
        .pending_formulas(repository_id, "CFA L2")
        .unwrap()
        .is_empty());
}

#[test]
fn changed_source_clears_ai_enrichment() {
    let notes = tempdir().unwrap();
    let document = notes.path().join("CFA L2").join("note.md");
    write_formula(
        &notes,
        "CFA L2/note.md",
        "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);

    let formula = &database.list_formulas(repository_id, "CFA L2").unwrap()[0];
    database
        .save_formula_ai(repository_id, "CFA L2", formula.id, "说明", "test-model")
        .unwrap();

    std::fs::write(
        &document,
        "# Note\n\n- <!-- cfa-formula -->\n  $$PV = FV_N/(1+r)^N$$\n",
    )
    .unwrap();
    database.index_repository(repository_id).unwrap();

    let formulas = database.list_formulas(repository_id, "CFA L2").unwrap();
    assert_eq!(formulas.len(), 1);
    assert_eq!(formulas[0].ai_markdown, None);
    assert_eq!(formulas[0].enriched_at, None);
    assert_eq!(
        database
            .pending_formulas(repository_id, "CFA L2")
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn removing_the_marker_removes_the_record() {
    let notes = tempdir().unwrap();
    let document = notes.path().join("CFA L2").join("note.md");
    write_formula(
        &notes,
        "CFA L2/note.md",
        "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);
    assert_eq!(
        database
            .list_formulas(repository_id, "CFA L2")
            .unwrap()
            .len(),
        1
    );

    std::fs::write(&document, "# Note\n\n- $$FV_N = PV(1+r)^N$$\n").unwrap();
    database.index_repository(repository_id).unwrap();
    assert!(database
        .list_formulas(repository_id, "CFA L2")
        .unwrap()
        .is_empty());
}

#[test]
fn list_and_pending_formulas_are_scope_isolated_and_literal() {
    let notes = tempdir().unwrap();
    for (path, label) in [
        ("CFA L2/main.md", "level two"),
        ("CFA L2 Extra/main.md", "similar prefix"),
        ("CFA L1/main.md", "level one"),
        ("CFA%L2/main.md", "percent"),
        ("CFA_L2/main.md", "underscore"),
    ] {
        write_formula(
            &notes,
            path,
            &format!("# {label}\n\n- <!-- cfa-formula -->\n  {label}\n"),
        );
    }
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);

    let level_two = database.list_formulas(repository_id, " CFA L2 ").unwrap();
    assert_eq!(level_two.len(), 1);
    assert_eq!(level_two[0].relative_path, "CFA L2/main.md");
    assert_eq!(
        database
            .pending_formulas(repository_id, "CFA L2")
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        database.list_formulas(repository_id, "CFA%L2").unwrap()[0].relative_path,
        "CFA%L2/main.md"
    );
    assert_eq!(
        database.list_formulas(repository_id, "CFA_L2").unwrap()[0].relative_path,
        "CFA_L2/main.md"
    );
}

#[test]
fn save_formula_ai_rejects_wrong_repository_or_scope_without_modifying_target() {
    let notes = tempdir().unwrap();
    write_formula(
        &notes,
        "CFA L2/main.md",
        "# Main\n\n- <!-- cfa-formula -->\n  formula\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);
    let other_notes = tempdir().unwrap();
    write_formula(
        &other_notes,
        "CFA L2/other.md",
        "# Other\n\n- <!-- cfa-formula -->\n  other formula\n",
    );
    let other_repository_id = add_indexed_repository(&database, &other_notes);
    let formula = database.list_formulas(repository_id, "CFA L2").unwrap()[0].clone();

    assert!(database
        .save_formula_ai(other_repository_id, "CFA L2", formula.id, "wrong", "model")
        .is_err());
    assert!(database
        .save_formula_ai(repository_id, "CFA L1", formula.id, "wrong", "model")
        .is_err());
    let unchanged = database.list_formulas(repository_id, "CFA L2").unwrap();
    assert_eq!(unchanged[0].ai_markdown, None);
}

#[test]
fn rejects_invalid_formula_scopes() {
    let notes = tempdir().unwrap();
    write_formula(
        &notes,
        "CFA L2/main.md",
        "# Main\n\n- <!-- cfa-formula -->\n  formula\n",
    );
    let database = Database::in_memory().unwrap();
    let repository_id = add_indexed_repository(&database, &notes);
    let formula_id = database.list_formulas(repository_id, "CFA L2").unwrap()[0].id;

    for scope in [
        "",
        "   ",
        "CFA L2/Equity",
        r"CFA L2\Equity",
        "CFA..L2",
        "..",
    ] {
        assert!(database.list_formulas(repository_id, scope).is_err());
        assert!(database.pending_formulas(repository_id, scope).is_err());
        assert!(database
            .save_formula_ai(repository_id, scope, formula_id, "markdown", "model")
            .is_err());
    }
}

#[test]
fn extraction_is_stable_across_index_runs() {
    let content = "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n";
    let first = extract_marked_formulas(content);
    let second = extract_marked_formulas(content);
    assert_eq!(first, second);
    assert_eq!(first[0].source_hash.len(), 64);
}
