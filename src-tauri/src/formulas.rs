use sha2::{Digest, Sha256};

pub const FORMULA_MARKER: &str = "<!-- cfa-formula -->";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkedFormula {
    pub heading: Option<String>,
    /// Zero-based position of the marker within the document.
    pub marker_index: usize,
    pub source_markdown: String,
    pub source_hash: String,
}

/// Extract formula entries explicitly marked with `<!-- cfa-formula -->` on a
/// list-item line. Each entry covers the item line plus its more-indented
/// continuation lines; a deeper-indented marked item is extracted on its own
/// and cut out of the enclosing entry. Markers inside fenced code blocks are
/// ignored.
pub fn extract_marked_formulas(content: &str) -> Vec<MarkedFormula> {
    let normalized = content.replace("\r\n", "\n");
    let lines = index_lines(&normalized);
    let mut formulas = Vec::new();

    for start in 0..lines.len() {
        if !is_marker_item(&lines[start]) {
            continue;
        }
        let end = item_end(&lines, start);
        let mut kept: Vec<String> = Vec::new();
        let mut cursor = start;
        while cursor < end {
            let line = &lines[cursor];
            if cursor > start && is_marker_item(line) {
                // A nested marked item owns its whole subtree; skip it here so
                // the parent entry does not duplicate it.
                cursor = item_end(&lines, cursor);
                continue;
            }
            kept.push(clean_line(line.text, cursor == start));
            cursor += 1;
        }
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

fn is_marker_item(line: &IndexedLine<'_>) -> bool {
    if line.fenced || !line.text.contains(FORMULA_MARKER) {
        return false;
    }
    let trimmed = line.text.trim_start();
    trimmed.starts_with("- ") || trimmed.starts_with("* ") || trimmed.starts_with("+ ")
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

fn clean_line(text: &str, own_item_line: bool) -> String {
    if own_item_line {
        text.replacen(FORMULA_MARKER, "", 1).trim_end().to_string()
    } else {
        text.to_string()
    }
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
        assert_eq!(
            formula.source_markdown,
            "For a present value $PV$:\n\n$$FV_N = PV(1+r)^N$$"
        );
    }

    #[test]
    fn keeps_inline_marker_text_and_supports_other_bullets() {
        let content = "- $FV_N = PV(1+r)^N$ <!-- cfa-formula -->\n* $PV = FV_N/(1+r)^N$ <!-- cfa-formula -->\n+ plain\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 2);
        assert_eq!(formulas[0].source_markdown, "- $FV_N = PV(1+r)^N$");
        assert_eq!(formulas[1].source_markdown, "* $PV = FV_N/(1+r)^N$");
        assert_eq!(formulas[1].marker_index, 1);
    }

    #[test]
    fn nested_marked_item_is_cut_out_of_the_parent() {
        let content = "# Note\n\n- <!-- cfa-formula -->\n  Parent text.\n  - <!-- cfa-formula -->\n    Child text.\n  Parent tail.\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 2);
        assert_eq!(formulas[0].source_markdown, "Parent text.\nParent tail.");
        assert_eq!(formulas[1].source_markdown, "Child text.");
        assert_eq!(formulas[1].marker_index, 1);
    }

    #[test]
    fn normalizes_crlf_line_endings() {
        let content = "# Note\r\n\r\n- <!-- cfa-formula -->\r\n  $$FV_N = PV(1+r)^N$$\r\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(formulas[0].source_markdown, "$$FV_N = PV(1+r)^N$$");
        assert_eq!(formulas[0].heading.as_deref(), Some("Note"));
    }

    #[test]
    fn ignores_markers_inside_code_fences() {
        let content = "# Note\n\n```\n- <!-- cfa-formula -->\n  $fake = 1$\n```\n\n- <!-- cfa-formula -->\n  $real = 2$\n\n~~~\n- <!-- cfa-formula -->\n~~~\n";
        let formulas = extract_marked_formulas(content);
        assert_eq!(formulas.len(), 1);
        assert_eq!(formulas[0].source_markdown, "$real = 2$");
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
}
