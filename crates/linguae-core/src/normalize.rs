use unicode_normalization::UnicodeNormalization;

pub fn normalize_language_code(code: &str) -> String {
    code.trim().to_lowercase()
}

/// Trim, collapse internal whitespace, and apply Unicode NFC normalization while preserving casing.
pub fn normalize_headword_display(headword: &str) -> String {
    headword
        .nfc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Normalize a headword for dictionary key lookup (NFC, collapsed spaces, lowercase).
pub fn normalize_headword_key(headword: &str, _language: &str) -> String {
    normalize_headword_display(headword).to_lowercase()
}

/// Normalize an explanation string solely for conflict equality comparison.
pub fn normalize_explanation_for_comparison(text: &str) -> String {
    text.replace("\r\n", "\n")
        .nfc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
