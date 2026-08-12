use cfa_tool_lib::markdown::parse_markdown;

#[test]
fn parses_obsidian_extensions_and_pp_span() {
    let source = "# Topic\n![[chapters/risk.md#VaR^formula-1|Risk formula]]\nThis is ==important==. ^block_2\n%%PP:level=2; label=\"fixed; income\"; note=a\\=b; escaped=x\\;y%%";
    let parsed = parse_markdown(source);

    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    assert_eq!(parsed.embeds.len(), 1);
    assert_eq!(parsed.embeds[0].target.path, "chapters/risk.md");
    assert_eq!(parsed.embeds[0].target.heading.as_deref(), Some("VaR"));
    assert_eq!(
        parsed.embeds[0].target.block_id.as_deref(),
        Some("formula-1")
    );
    assert_eq!(parsed.embeds[0].alias.as_deref(), Some("Risk formula"));
    assert_eq!(parsed.highlights[0].text, "important");
    assert_eq!(parsed.block_ids[0].id, "block_2");
    assert_eq!(
        parsed.property_spans[0].properties["label"],
        "fixed; income"
    );
    assert_eq!(parsed.property_spans[0].properties["note"], "a=b");
    assert_eq!(parsed.property_spans[0].properties["escaped"], "x;y");

    let block_only = parse_markdown("![[chapters/risk.md#^formula-1]]");
    assert_eq!(block_only.embeds[0].target.path, "chapters/risk.md");
    assert_eq!(block_only.embeds[0].target.heading, None);
    assert_eq!(
        block_only.embeds[0].target.block_id.as_deref(),
        Some("formula-1")
    );

    let image_block = parse_markdown("![[image.png|291]]^8484ea\ntext^not-a-block");
    assert_eq!(image_block.block_ids.len(), 1);
    assert_eq!(image_block.block_ids[0].line, 1);
    assert_eq!(image_block.block_ids[0].id, "8484ea");
}

#[test]
fn malformed_inline_constructs_are_diagnostics_not_panics() {
    let parsed = parse_markdown("before %%PP:a='open; b=2%% after ==open\n![[broken");
    assert!(parsed.property_spans.is_empty());
    assert!(parsed.embeds.is_empty());
    assert!(parsed.highlights.is_empty());
    assert!(parsed.diagnostics.len() >= 3);
}
