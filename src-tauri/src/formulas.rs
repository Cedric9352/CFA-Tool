use sha2::{Digest, Sha256};

pub const FORMULA_MARKER: &str = "<!-- cfa-formula -->";

/// Inline HTML spans that mark practice/mock exam points. A list item
/// containing any of these is extracted like a `<!-- cfa-formula -->` entry,
/// so the formula handbook also collects exam-point knowledge.
const PRACTICE_SPAN_CLASSES: &[&str] = &["cfa-mock", "cfa-practice-pack"];

/// `Some(class)` when `text` contains a `<span class="…">` opening tag whose
/// `class` attribute lists one of the practice span classes, e.g. `cfa-mock` or
/// `cfa-mock highlight`. Single-quoted attributes are also accepted.
fn practice_span_class(text: &str) -> Option<&'static str> {
    PRACTICE_SPAN_CLASSES
        .iter()
        .copied()
        .find(|class| has_span_class(text, class))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkedFormula {
    pub heading: Option<String>,
    /// Zero-based position of the marker within the document.
    pub marker_index: usize,
    pub source_markdown: String,
    pub source_hash: String,
}

/// Extract formula entries from list items explicitly marked with
/// `<!-- cfa-formula -->` or with a `cfa-mock` / `cfa-practice-pack` inline
/// span. Each entry covers the item line plus its more-indented continuation
/// lines. When a marked item nests another marked item, only the largest
/// enclosing (outermost) block is extracted — the inner marked item is kept
/// verbatim inside its parent rather than being split out on its own. A single
/// item carrying overlapping markers (for example both `<!-- cfa-formula -->`
/// and a practice span) is extracted only once. Markers are preserved in the
/// stored markdown; markers inside fenced code blocks are ignored.
pub fn extract_marked_formulas(content: &str) -> Vec<MarkedFormula> {
    let normalized = content.replace("\r\n", "\n");
    let lines = index_lines(&normalized);
    let mut formulas = Vec::new();

    // Collect the outermost marked items. A marked item whose line falls inside
    // an earlier outermost item's span is merged into that parent rather than
    // extracted separately.
    let mut outer: Vec<(usize, usize)> = Vec::new();
    for start in 0..lines.len() {
        if !is_marked_item(&lines[start]) {
            continue;
        }
        if outer.iter().any(|(open, end)| start >= *open && start < *end) {
            // This marked line belongs to an enclosing block already chosen as
            // outermost; do not start a nested entry here.
            continue;
        }
        outer.push((start, item_end(&lines, start)));
    }

    for (start, end) in outer {
        let mut kept: Vec<String> = Vec::with_capacity(end - start + 1);
        // An orphaned marked child — marked but enclosed by an unmarked list
        // item — is extracted alone and reads out of context. Prepend the
        // nearest less-indented unmarked parent item line (e.g. `Hotel`) as an
        // anchor so the entry carries its topic with it.
        if let Some(parent) = parent_context_line(&lines, start) {
            kept.push(parent.to_string());
        }
        kept.extend(lines[start..end].iter().map(|line| line.text.to_string()));
        let source_markdown = dedent(kept);
        if source_markdown.is_empty() {
            continue;
        }
        let source_hash = format!("{:x}", Sha256::digest(source_markdown.as_bytes()));
        formulas.push(MarkedFormula {
            heading: lines[start].heading.clone(),
            marker_index: formulas.len(),
            source_markdown,
            source_hash,
        });
    }
    formulas
}

struct IndexedLine<'a> {
    text: &'a str,
    indent: usize,
    blank: bool,
    fenced: bool,
    heading: Option<String>,
}

fn index_lines(content: &str) -> Vec<IndexedLine<'_>> {
    let mut lines = Vec::new();
    let mut in_fence = false;
    let mut heading: Option<String> = None;

    for text in content.split('\n') {
        let trimmed = text.trim_start();
        let indent = text.len() - trimmed.len();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            lines.push(IndexedLine {
                text,
                indent,
                blank: false,
                fenced: true,
                heading: heading.clone(),
            });
            continue;
        }
        if !in_fence {
            if let Some(next) = parse_heading(text) {
                heading = Some(next);
            }
        }
        lines.push(IndexedLine {
            text,
            indent,
            blank: trimmed.is_empty(),
            fenced: in_fence,
            heading: heading.clone(),
        });
    }
    lines
}

fn is_marked_item(line: &IndexedLine<'_>) -> bool {
    if line.fenced {
        return false;
    }
    let trimmed = line.text.trim_start();
    if !(trimmed.starts_with("- ") || trimmed.starts_with("* ") || trimmed.starts_with("+ ")) {
        return false;
    }
    // A list item counts as a marked entry when it carries a formula marker
    // inline or wraps its content in a practice/mock span. When both appear on
    // the same line it is still one entry — we iterate line by line, so the
    // outer loop visits it exactly once.
    line.text.contains(FORMULA_MARKER) || practice_span_class(line.text).is_some()
}

/// Whether `line` begins a list item (`- `/`* `/`+ `), regardless of any marker.
/// Used to locate the unmarked parent item that gives an orphaned marked child
/// its context.
fn is_list_item(line: &IndexedLine<'_>) -> bool {
    if line.fenced || line.blank {
        return false;
    }
    let trimmed = line.text.trim_start();
    trimmed.starts_with("- ") || trimmed.starts_with("* ") || trimmed.starts_with("+ ")
}

/// A marked child that marks only the child — not its enclosing list item — is
/// extracted as a bare fragment (`- <span ...>Consumer credit</span>`), which
/// reads out of context. To make such an entry self-explanatory we prepend the
/// nearest less-indented, unmarked list item above it (e.g. `Hotel`), which is
/// the closest prose that anchors the fragment to its topic. We stop as soon as
/// we meet a line indented shallower than the marked item unless it both is a
/// list item and carries no marker of its own; a marked ancestor is handled by
/// the outermost-block merge instead, and a heading does not count as a parent
/// (it already doubles as the entry's group heading).
fn parent_context_line<'a>(lines: &'a [IndexedLine<'_>], start: usize) -> Option<&'a str> {
    let item_indent = lines[start].indent;
    let mut index = start;
    while index > 0 {
        index -= 1;
        let line = &lines[index];
        if line.fenced || line.blank {
            continue;
        }
        // A shallower line is the boundary above. If it is the parent list item
        // we want, keep it; otherwise it is a heading/paragraph and bailing out
        // keeps us from bubbling up past the topical break.
        if line.indent < item_indent {
            if is_list_item(line) && !is_marked_item(line) {
                return Some(line.text);
            }
            return None;
        }
    }
    None
}

/// End (exclusive) of the list item starting at `start`: its own line plus
/// every following line that is blank or indented deeper than the item.
fn item_end(lines: &[IndexedLine<'_>], start: usize) -> usize {
    let indent = lines[start].indent;
    let mut end = start + 1;
    while end < lines.len() {
        let line = &lines[end];
        if !line.blank && line.indent <= indent {
            break;
        }
        end += 1;
    }
    end
}

/// Whether `text` contains a `<span class="…">` opening tag whose `class`
/// attribute lists `target` (e.g. `cfa-mock` or `cfa-mock highlight`). Both
/// single- and double-quoted attributes are accepted.
fn has_span_class(text: &str, target: &str) -> bool {
    let bytes = text.as_bytes();
    let mut cursor = 0;
    while let Some(relative) = text[cursor..].find("class=") {
        let key_start = cursor + relative;
        let after = key_start + "class=".len();
        let Some(&quote @ (b'"' | b'\'')) = bytes.get(after) else {
            cursor = after;
            continue;
        };
        let value_start = after + 1;
        let value_end = text[value_start..]
            .find(quote as char)
            .map(|index| value_start + index)
            .unwrap_or(text.len());
        let found = text[value_start..value_end]
            .split_whitespace()
            .any(|candidate| candidate == target);
        if found && is_span_open_tag(text, key_start) {
            return true;
        }
        if value_end >= text.len() {
            break;
        }
        cursor = value_end + 1;
    }
    false
}

/// Confirm the `<` immediately preceding `class=` starts a `<span` tag, so we
/// only match actual span containers rather than any element that carries a
/// coincidental class.
fn is_span_open_tag(text: &str, key_start: usize) -> bool {
    let Some(tag_open) = text[..key_start].rfind('<') else {
        return false;
    };
    text[tag_open..]
        .trim_start_matches('<')
        .starts_with("span")
}

/// Turn the kept lines into standalone Markdown: drop a bullet-only first
/// line (the marker was the whole item), remove the common leading indent,
/// and trim surrounding blank lines.
fn dedent(mut lines: Vec<String>) -> String {
    if lines
        .first()
        .is_some_and(|first| matches!(first.trim(), "-" | "*" | "+"))
    {
        lines.remove(0);
    }
    let min_indent = lines
        .iter()
        .filter(|line| !line.trim().is_empty())
        .map(|line| line.len() - line.trim_start().len())
        .min()
        .unwrap_or(0);
    let dedented: Vec<String> = lines
        .iter()
        .map(|line| {
            if line.trim().is_empty() {
                String::new()
            } else {
                line[min_indent..].to_string()
            }
        })
        .collect();
    dedented.join("\n").trim_matches('\n').to_string()
}

fn parse_heading(line: &str) -> Option<String> {
    let trimmed = line.trim_start();
    let hashes = trimmed.bytes().take_while(|byte| *byte == b'#').count();
    if !(1..=6).contains(&hashes) || trimmed.as_bytes().get(hashes) != Some(&b' ') {
        return None;
    }
    let heading = trimmed[hashes + 1..].trim();
    (!heading.is_empty()).then(|| heading.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_marked_item_with_continuation_lines() {
        let content = "# TVM\n\n## Compounding\n\n- <!-- cfa-formula -->\n  For a present value $PV$:\n\n  $$FV_N = PV(1+r)^N$$\n\n- Ordinary note.\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        let formula = &formulas[0];
        assert_eq!(formula.heading.as_deref(), Some("Compounding"));
        assert_eq!(formula.marker_index, 0);
        // The marker comment and the continuation-line indentation are preserved.
        assert_eq!(
            formula.source_markdown,
            "- <!-- cfa-formula -->\n  For a present value $PV$:\n\n  $$FV_N = PV(1+r)^N$$"
        );
    }

    #[test]
    fn keeps_inline_marker_text_and_supports_other_bullets() {
        let content = "- $FV_N = PV(1+r)^N$ <!-- cfa-formula -->\n* $PV = FV_N/(1+r)^N$ <!-- cfa-formula -->\n+ plain\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 2);
        assert_eq!(formulas[0].source_markdown, "- $FV_N = PV(1+r)^N$ <!-- cfa-formula -->");
        assert_eq!(formulas[1].source_markdown, "* $PV = FV_N/(1+r)^N$ <!-- cfa-formula -->");
        assert_eq!(formulas[1].marker_index, 1);
    }

    #[test]
    fn nested_marked_item_is_merged_into_the_parent() {
        let content = "# Note\n\n- <!-- cfa-formula -->\n  Parent text.\n  - <!-- cfa-formula -->\n    Child text.\n  Parent tail.\n";
        let formulas = extract_marked_formulas(content);
        // Only the outermost marked block is extracted; the inner marker is
        // preserved verbatim inside the parent rather than split out.
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <!-- cfa-formula -->\n  Parent text.\n  - <!-- cfa-formula -->\n    Child text.\n  Parent tail."
        );
    }

    #[test]
    fn sibling_marked_items_are_extracted_separately() {
        let content = "# Note\n\n- <!-- cfa-formula -->\n  First.\n\n- <!-- cfa-formula -->\n  Second.\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 2);
        assert_eq!(formulas[0].source_markdown, "- <!-- cfa-formula -->\n  First.");
        assert_eq!(formulas[1].source_markdown, "- <!-- cfa-formula -->\n  Second.");
        assert_eq!(formulas[1].marker_index, 1);
    }

    #[test]
    fn normalizes_crlf_line_endings() {
        let content = "# Note\r\n\r\n- <!-- cfa-formula -->\r\n  $$FV_N = PV(1+r)^N$$\r\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$"
        );
        assert_eq!(formulas[0].heading.as_deref(), Some("Note"));
    }

    #[test]
    fn ignores_markers_inside_code_fences() {
        let content = "# Note\n\n```\n- <!-- cfa-formula -->\n  $fake = 1$\n```\n\n- <!-- cfa-formula -->\n  $real = 2$\n\n~~~\n- <!-- cfa-formula -->\n~~~\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(formulas[0].source_markdown, "- <!-- cfa-formula -->\n  $real = 2$");
    }

    #[test]
    fn ignores_unmarked_math_and_non_list_markers() {
        let content = "# Note\n\n$PV$ and $$FV_N = PV(1+r)^N$$\n\n<!-- cfa-formula -->\n\nText <!-- cfa-formula --> here.\n";
        assert!(extract_marked_formulas(content).is_empty());
    }

    #[test]
    fn source_hash_is_stable_and_content_sensitive() {
        let content = "# Note\n\n- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$\n";
        let first = extract_marked_formulas(content);
        let second = extract_marked_formulas(content);
        assert_eq!(first[0].source_hash, second[0].source_hash);
        assert_eq!(first[0].source_hash.len(), 64);

        let changed =
            extract_marked_formulas("# Note\n\n- <!-- cfa-formula -->\n  $$PV = FV_N/(1+r)^N$$\n");
        assert_ne!(first[0].source_hash, changed[0].source_hash);
    }

    #[test]
    fn extracts_practice_pack_span_item_and_keeps_the_span() {
        let content = "# Equity\n\n## Valuation\n\n- <span class=\"cfa-practice-pack\">Price multiples signal over- or undervaluation.</span>\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(formulas[0].heading.as_deref(), Some("Valuation"));
        assert_eq!(
            formulas[0].source_markdown,
            "- <span class=\"cfa-practice-pack\">Price multiples signal over- or undervaluation.</span>"
        );
    }

    #[test]
    fn extracts_mock_span_wrapping_only_part_and_keeps_it() {
        let content = "- Watch the <span class=\"cfa-mock\">yield curve</span> for a flattening signal.\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- Watch the <span class=\"cfa-mock\">yield curve</span> for a flattening signal."
        );
    }

    #[test]
    fn extracts_span_item_with_continuation_lines() {
        let content = "# Note\n\n- <span class=\"cfa-mock\">Mock exam point.</span>\n  Distinguish nominal from effective rates.\n\n  - Sub-bullet that stays because it is not marked.\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <span class=\"cfa-mock\">Mock exam point.</span>\n  Distinguish nominal from effective rates.\n\n  - Sub-bullet that stays because it is not marked."
        );
    }

    #[test]
    fn overlapping_formula_marker_and_span_keeps_both() {
        let content = "# Note\n\n- <span class=\"cfa-mock\">$D_1 = D_0(1+g)$</span> <!-- cfa-formula -->\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(formulas[0].marker_index, 0);
        assert_eq!(
            formulas[0].source_markdown,
            "- <span class=\"cfa-mock\">$D_1 = D_0(1+g)$</span> <!-- cfa-formula -->"
        );
    }

    #[test]
    fn nested_practice_span_is_merged_into_the_formula_parent() {
        let content = "# Note\n\n- <!-- cfa-formula -->\n  Parent formula text.\n  - <span class=\"cfa-mock\">Nested mock point.</span>\n  Parent tail.\n";
        let formulas = extract_marked_formulas(content);
        // The outermost block (the formula item) absorbs the nested mock span;
        // both markers are preserved and the child is not extracted separately.
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <!-- cfa-formula -->\n  Parent formula text.\n  - <span class=\"cfa-mock\">Nested mock point.</span>\n  Parent tail."
        );
    }

    #[test]
    fn ignores_practice_spans_inside_code_fences_and_on_non_list_lines() {
        let content = "# Note\n\n```\n- <span class=\"cfa-mock\">fake</span>\n```\n\nText <span class=\"cfa-mock\">not an item</span> here.\n";
        assert!(extract_marked_formulas(content).is_empty());
    }

    #[test]
    fn orphaned_marked_child_inherits_nearest_unmarked_parent_item() {
        // Only the child is marked; the enclosing list item `Hotel` is plain.
        let content = "# Real estate\n\n## Investment characteristics\n\n- Investment characteristics\n  - Hotel\n    - <span class=\"cfa-mock\">[E1S1-39]</span>Consumer credit\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        // The bare fragment now carries its nearest unmarked parent (`Hotel`)
        // as an anchoring line, so the entry reads `Hotel` then the mock point.
        assert_eq!(
            formulas[0].source_markdown,
            "- Hotel\n  - <span class=\"cfa-mock\">[E1S1-39]</span>Consumer credit"
        );
    }

    #[test]
    fn does_not_inherit_parent_when_parent_is_already_marked() {
        // Both parent and child are marked: the outermost-block merge keeps the
        // child inside the parent, so no separate entry is produced (and no
        // extra parent line is prepended).
        let content = "# Note\n\n- <span class=\"cfa-practice-pack\">Parent topic</span>\n  - <span class=\"cfa-mock\">Child point</span>\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <span class=\"cfa-practice-pack\">Parent topic</span>\n  - <span class=\"cfa-mock\">Child point</span>"
        );
    }

    #[test]
    fn does_not_inherit_across_heading_when_no_parent_item_exists() {
        // An orphaned marked item directly under a heading has no enclosing list
        // item; the heading is not treated as a parent, so nothing is prepended.
        let content = "## Valuation\n\n- <span class=\"cfa-practice-pack\">[PP-68]</span>Merger arbitrage\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- <span class=\"cfa-practice-pack\">[PP-68]</span>Merger arbitrage"
        );
    }

    #[test]
    fn inherits_only_parent_first_line_when_parent_has_continuations() {
        // The parent item spans multiple lines; only its first (bullet) line is
        // prepended as context, not its continuation lines.
        let content = "- Office\n  Demand depends on employment.\n  Length varies.\n  - <span class=\"cfa-practice-pack\">[PP-29]</span>Demand depends on consumer spending\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- Office\n  - <span class=\"cfa-practice-pack\">[PP-29]</span>Demand depends on consumer spending"
        );
    }

    #[test]
    fn inherits_parent_strips_no_indent_below_parent() {
        // When the orphan child sits two levels deep, the inherited parent line
        // is the nearest shallower item only (one level up), not a grandparent.
        let content = "- Grand topic\n  - Direct parent\n    - <span class=\"cfa-mock\">Leaf point</span>\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(
            formulas[0].source_markdown,
            "- Direct parent\n  - <span class=\"cfa-mock\">Leaf point</span>"
        );
    }
}
