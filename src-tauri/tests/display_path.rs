use cfa_tool_lib::path_safety::strip_windows_verbatim_prefix;

#[test]
fn removes_windows_verbatim_path_prefixes_for_display() {
    assert_eq!(
        strip_windows_verbatim_prefix(r"\\?\D:\work\cfa-notes"),
        r"D:\work\cfa-notes"
    );
    assert_eq!(
        strip_windows_verbatim_prefix(r"\\?\UNC\server\share\notes"),
        r"\\server\share\notes"
    );
    assert_eq!(
        strip_windows_verbatim_prefix("/Users/test/cfa-notes"),
        "/Users/test/cfa-notes"
    );
}
