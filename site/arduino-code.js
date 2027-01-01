// A display-only tokenizer. Keep whitespace and literal text byte-for-byte.
function paintArduino(pre, source = pre.textContent) {
  const rx =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|<\w+\.h>|#\s*\w+|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)(?:[uUlLfF]+)?\b|\b[A-Za-z_]\w*/g;
  const parts = document.createDocumentFragment();
  let end = 0;
  for (const m of source.matchAll(rx)) {
    const token = m[0],
      pos = m.index;
    const kind = token.startsWith("/")
      ? "comment"
      : /^["'<]/.test(token)
        ? "literal"
        : /^#/.test(token)
          ? "directive"
          : /^\d|^[A-Z][A-Z0-9_]+$|^(?:true|false)$/.test(token)
            ? "constant"
            : /^(?:int|void|bool|auto|const|constexpr|unsigned|enum|char|struct|class|float|double|long|static|u?int\d+_t|size_t|using|namespace|if|else|for|return|while|break|switch|case|continue|template|typename)$/.test(
                  token,
                )
              ? "keyword"
              : /^\s*\(/.test(source.slice(pos + token.length))
                ? "function"
                : /^[A-Z]/.test(token)
                  ? "object"
                  : "";
    if (!kind) continue;
    parts.append(source.slice(end, pos));
    const span = document.createElement("span");
    span.className = "cpp-" + kind;
    span.textContent = token;
    parts.append(span);
    end = pos + token.length;
  }
  parts.append(source.slice(end));
  pre.replaceChildren(parts);
}
