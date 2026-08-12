use crate::models::{
    Citation, MarkdownBlockId, MarkdownEmbed, MarkdownHighlight, ParseDiagnostic, ParsedMarkdown,
    PropertySpan,
};
use std::collections::BTreeMap;

pub fn parse_markdown(markdown: &str) -> ParsedMarkdown {
    let normalized = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let mut diagnostics = Vec::new();
    ParsedMarkdown {
        embeds: parse_embeds(&normalized, &mut diagnostics),
        highlights: parse_highlights(&normalized, &mut diagnostics),
        block_ids: parse_block_ids(&normalized),
        property_spans: parse_property_spans(&normalized, &mut diagnostics),
        normalized,
        diagnostics,
    }
}

fn parse_embeds(input: &str, diagnostics: &mut Vec<ParseDiagnostic>) -> Vec<MarkdownEmbed> {
    let mut result = Vec::new();
    let mut cursor = 0;
    while let Some(relative) = input[cursor..].find("![[") {
        let start = cursor + relative;
        let body_start = start + 3;
        let Some(close_relative) = input[body_start..].find("]]") else {
            diagnostics.push(ParseDiagnostic {
                offset: start,
                message: "unclosed Obsidian embed".into(),
            });
            break;
        };
        let end = body_start + close_relative + 2;
        let body = &input[body_start..body_start + close_relative];
        let (target, alias) = split_once_unescaped(body, '|');
        match parse_citation(target.trim()) {
            Some(citation) => result.push(MarkdownEmbed {
                start,
                end,
                target: citation,
                alias: alias.map(|value| unescape(value.trim())),
            }),
            None => diagnostics.push(ParseDiagnostic {
                offset: start,
                message: "embed target is empty".into(),
            }),
        }
        cursor = end;
    }
    result
}

fn parse_citation(value: &str) -> Option<Citation> {
    if value.is_empty() {
        return None;
    }
    let (before_block, block_id) = match value.rsplit_once('^') {
        Some((left, right)) if valid_identifier(right) => (left, Some(right.to_string())),
        _ => (value, None),
    };
    let (path, heading) = match before_block.split_once('#') {
        Some((path, heading)) if !heading.trim().is_empty() => {
            (path.trim(), Some(heading.trim().to_string()))
        }
        Some((path, _)) => (path.trim(), None),
        None => (before_block.trim(), None),
    };
    if path.is_empty()
        || std::path::Path::new(path).is_absolute()
        || path.split(['/', '\\']).any(|part| part == "..")
    {
        return None;
    }
    Some(Citation {
        path: path.to_string(),
        heading,
        block_id,
    })
}

fn parse_highlights(input: &str, diagnostics: &mut Vec<ParseDiagnostic>) -> Vec<MarkdownHighlight> {
    let mut result = Vec::new();
    let bytes = input.as_bytes();
    let mut cursor = 0;
    while cursor + 1 < bytes.len() {
        if bytes[cursor] == b'=' && bytes[cursor + 1] == b'=' && !is_escaped(bytes, cursor) {
            let start = cursor;
            cursor += 2;
            let content_start = cursor;
            let mut found = None;
            while cursor + 1 < bytes.len() {
                if bytes[cursor] == b'\n' {
                    break;
                }
                if bytes[cursor] == b'=' && bytes[cursor + 1] == b'=' && !is_escaped(bytes, cursor)
                {
                    found = Some(cursor);
                    break;
                }
                cursor += 1;
            }
            if let Some(content_end) = found {
                if content_end > content_start {
                    result.push(MarkdownHighlight {
                        start,
                        end: content_end + 2,
                        text: unescape(&input[content_start..content_end]),
                    });
                }
                cursor = content_end + 2;
            } else {
                diagnostics.push(ParseDiagnostic {
                    offset: start,
                    message: "unclosed highlight".into(),
                });
                cursor = content_start;
            }
        } else {
            cursor += 1;
        }
    }
    result
}

fn parse_block_ids(input: &str) -> Vec<MarkdownBlockId> {
    input
        .lines()
        .enumerate()
        .filter_map(|(line_index, line)| {
            let trimmed = line.trim_end();
            let caret = trimmed.rfind('^')?;
            let bytes = trimmed.as_bytes();
            let valid_prefix = caret == 0
                || bytes[caret - 1].is_ascii_whitespace()
                || (caret >= 2 && &bytes[caret - 2..caret] == b"]]");
            if !valid_prefix {
                return None;
            }
            let id = &trimmed[caret + 1..];
            valid_identifier(id).then(|| MarkdownBlockId {
                line: line_index + 1,
                id: id.to_string(),
            })
        })
        .collect()
}

fn parse_property_spans(input: &str, diagnostics: &mut Vec<ParseDiagnostic>) -> Vec<PropertySpan> {
    let mut spans = Vec::new();
    let mut cursor = 0;
    while let Some(relative) = input[cursor..].find("%%PP:") {
        let start = cursor + relative;
        let body_start = start + 5;
        let Some(close_relative) = find_unescaped_terminator(&input[body_start..]) else {
            diagnostics.push(ParseDiagnostic {
                offset: start,
                message: "unclosed PP span".into(),
            });
            break;
        };
        let body_end = body_start + close_relative;
        let end = body_end + 2;
        let raw = input[start..end].to_string();
        match parse_properties(&input[body_start..body_end]) {
            Ok(properties) => spans.push(PropertySpan {
                start,
                end,
                properties,
                raw,
            }),
            Err(message) => diagnostics.push(ParseDiagnostic {
                offset: start,
                message,
            }),
        }
        cursor = end;
    }
    spans
}

fn find_unescaped_terminator(input: &str) -> Option<usize> {
    let bytes = input.as_bytes();
    let mut quote = None;
    let mut escaped = false;
    let mut index = 0;
    while index + 1 < bytes.len() {
        let byte = bytes[index];
        if escaped {
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else if quote == Some(byte) {
            quote = None;
        } else if quote.is_none() && (byte == b'\'' || byte == b'"') {
            quote = Some(byte);
        } else if quote.is_none() && byte == b'%' && bytes[index + 1] == b'%' {
            return Some(index);
        }
        index += 1;
    }
    None
}

fn parse_properties(input: &str) -> Result<BTreeMap<String, String>, String> {
    let pairs = split_quoted(input, ';')?;
    let mut properties = BTreeMap::new();
    for pair in pairs {
        if pair.trim().is_empty() {
            continue;
        }
        let (key, value) = split_key_value(pair)?;
        let key = key.trim();
        if key.is_empty()
            || !key.chars().all(|character| {
                character.is_ascii_alphanumeric() || matches!(character, '_' | '-')
            })
        {
            return Err(format!("invalid PP key: {key}"));
        }
        if properties.contains_key(key) {
            return Err(format!("duplicate PP key: {key}"));
        }
        properties.insert(key.to_string(), decode_value(value.trim())?);
    }
    if properties.is_empty() {
        return Err("PP span contains no properties".into());
    }
    Ok(properties)
}

fn split_quoted(input: &str, delimiter: char) -> Result<Vec<&str>, String> {
    let mut result = Vec::new();
    let mut quote = None;
    let mut escaped = false;
    let mut start = 0;
    for (index, character) in input.char_indices() {
        if escaped {
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else if quote == Some(character) {
            quote = None;
        } else if quote.is_none() && matches!(character, '\'' | '"') {
            quote = Some(character);
        } else if quote.is_none() && character == delimiter {
            result.push(&input[start..index]);
            start = index + character.len_utf8();
        }
    }
    if quote.is_some() {
        return Err("unterminated quoted PP value".into());
    }
    result.push(&input[start..]);
    Ok(result)
}

fn split_key_value(input: &str) -> Result<(&str, &str), String> {
    let mut quote = None;
    let mut escaped = false;
    for (index, character) in input.char_indices() {
        if escaped {
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else if quote == Some(character) {
            quote = None;
        } else if quote.is_none() && matches!(character, '\'' | '"') {
            quote = Some(character);
        } else if quote.is_none() && character == '=' {
            return Ok((&input[..index], &input[index + 1..]));
        }
    }
    Err(format!("PP property lacks '=': {}", input.trim()))
}

fn decode_value(value: &str) -> Result<String, String> {
    let unquoted = if value.len() >= 2 {
        let first = value.as_bytes()[0];
        let last = value.as_bytes()[value.len() - 1];
        if (first == b'"' && last == b'"') || (first == b'\'' && last == b'\'') {
            &value[1..value.len() - 1]
        } else if first == b'"' || first == b'\'' || last == b'"' || last == b'\'' {
            return Err("mismatched PP value quotes".into());
        } else {
            value
        }
    } else {
        value
    };
    Ok(unescape(unquoted))
}

fn split_once_unescaped(input: &str, delimiter: char) -> (&str, Option<&str>) {
    let mut escaped = false;
    for (index, character) in input.char_indices() {
        if escaped {
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else if character == delimiter {
            return (
                &input[..index],
                Some(&input[index + character.len_utf8()..]),
            );
        }
    }
    (input, None)
}

fn valid_identifier(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

fn is_escaped(bytes: &[u8], index: usize) -> bool {
    let mut slashes = 0;
    let mut cursor = index;
    while cursor > 0 && bytes[cursor - 1] == b'\\' {
        slashes += 1;
        cursor -= 1;
    }
    slashes % 2 == 1
}

fn unescape(value: &str) -> String {
    let mut result = String::with_capacity(value.len());
    let mut escaped = false;
    for character in value.chars() {
        if escaped {
            result.push(character);
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else {
            result.push(character);
        }
    }
    if escaped {
        result.push('\\');
    }
    result
}
