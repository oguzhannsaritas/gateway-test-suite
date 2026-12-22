const quote = (value) => JSON.stringify(String(value));
const safeName = (name) => name.replace(/[^a-zA-Z0-9_]+/gu, "_").replace(/^_+|_+$/gu, "");
const sensitiveHeader = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|x-auth-token|x-access-token)$/iu;

function requestName(method, target) {
  const path = target.replace(/^https?:\/\/[^/]+/iu, "");
  return [safeName(method), safeName(path)].filter(Boolean).join("_").slice(0, 64);
}

function uniqueName(script, prefix) {
  let name = prefix;
  for (let index = 2; new RegExp(`\\b${name}\\b`, "u").test(script); index += 1) name = `${prefix}_${index}`;
  return name;
}

export function curlRequest(parsed) {
  return {
    method: parsed.method,
    target: parsed.url,
    query: parsed.query.map(({ key, value }) => [key, value]),
    headers: parsed.headers.map(({ key, value }) => {
      if (!sensitiveHeader.test(key)) return { key, value };
      const scheme = /^(Bearer|Basic)\s/iu.exec(value)?.[1];
      return { key, variable: safeName(key.toLowerCase()), prefix: scheme ? `${scheme} ` : "" };
    }),
    body: parsed.bodyType === "none" ? undefined : parsed.body,
    contentType: parsed.contentType || (parsed.bodyType === "json" ? "application/json" : parsed.bodyType === "form" ? "application/x-www-form-urlencoded" : undefined),
  };
}

export function nativeRequestToScript(language, script, request) {
  return language === "python" ? pythonRequest(script, request) : goRequest(script, request);
}

function requestParts(request) {
  const { method, target, baseKey, query = [], headers = [], body, multipart = false } = request;
  return { method, target, baseKey, query, headers, body, multipart, expected: request.expected || 200, jsonField: request.jsonField };
}

function pythonRequest(script, request) {
  const { method, target, baseKey, query, headers, body, multipart, expected, jsonField } = requestParts(request);
  const retry = request.retry === true;
  const name = uniqueName(script, `Generated_${requestName(method, target)}`);
  const lines = [
    "import unittest",
    "",
    `class ${name}(unittest.TestCase):`,
    "    def test_request(self):",
    "        from urllib.error import HTTPError",
    "        from urllib.parse import quote, urlencode",
    "        from urllib.request import Request, urlopen",
    "",
    `        url = ${baseKey ? `env[${quote(baseKey)}].rstrip("/") + ` : ""}${quote(target)}`,
  ];
  if (retry) lines.push("        from time import sleep");
  for (const match of target.matchAll(/\{([^{}]+)\}/gu)) {
    const key = safeName(match[1]);
    lines.push(`        url = url.replace(${quote(match[0])}, quote(str(env[${quote(key)}]), safe=""))`);
  }
  if (query.length) {
    const pairs = query.map(([key, value]) => `(${quote(key)}, ${quote(value)})`).join(", ");
    lines.push(`        url += ("&" if "?" in url else "?") + urlencode([${pairs}])`);
  }
  lines.push("        headers = {}");
  for (const { key, value, variable, prefix = "" } of headers) {
    lines.push(`        headers[${quote(key)}] = ${variable ? `${quote(prefix)} + env[${quote(variable)}]` : quote(value)}`);
  }
  if (multipart) {
    lines.push(
      '        boundary = "gts-test-boundary"',
      '        headers["Content-Type"] = "multipart/form-data; boundary=" + boundary',
      '        data = (f"--{boundary}\\r\\nContent-Disposition: form-data; name=\\"file\\"; filename=\\"example.txt\\"\\r\\n"',
      '                f"Content-Type: text/plain\\r\\n\\r\\nsample\\r\\n--{boundary}--\\r\\n").encode()',
    );
  } else {
    if (request.contentType && !headers.some(({ key }) => key.toLowerCase() === "content-type")) lines.push(`        headers["Content-Type"] = ${quote(request.contentType)}`);
    lines.push(`        data = ${body === undefined ? "None" : `${quote(body)}.encode("utf-8")`}`);
  }
  lines.push(
    `        request = Request(url, data=data, headers=headers, method=${quote(method)})`,
  );
  if (retry) lines.push(
    "        for attempt in range(3):",
    "            try:",
    "                response = urlopen(request, timeout=15)",
    "            except HTTPError as error:",
    "                response = error",
    `            if response.status == ${expected} or attempt == 2:`,
    "                break",
    "            response.close()",
    "            sleep(1)",
  );
  else lines.push(
    "        try:",
    "            response = urlopen(request, timeout=15)",
    "        except HTTPError as error:",
    "            response = error",
  );
  lines.push(
    "        with response:",
    `            self.assertEqual(response.status, ${expected})`,
  );
  if (jsonField) lines.push("            import json", `            self.assertIn(${quote(jsonField)}, json.load(response))`);
  return `${script.trimEnd()}${script.trim() ? "\n\n" : ""}${lines.join("\n")}\n`;
}

// Reuse existing imports (including named imports). Add only missing imports after package.
function goImports(script, packages) {
  const pkg = /^[\t ]*package[\t ]+\w+[^\r\n]*/mu.exec(script);
  if (!pkg) throw new Error("Go dosyasında package satırı gerekli.");
  const imports = new Map();
  const declarations = script.slice(pkg.index + pkg[0].length).matchAll(/^[\t ]*import[\t ]+(?:\(([\s\S]*?)\)|([^\r\n]+))/gmu);
  for (const declaration of declarations) {
    for (const match of (declaration[1] ?? declaration[2]).matchAll(/(?:^|;)[\t ]*(?:([\w.]+)[\t ]+)?["`]([^"`]+)["`]/gmu)) {
      imports.set(match[2], match[1] || match[2].split("/").at(-1));
    }
  }
  const added = [];
  const occupied = new Set(imports.values());
  const aliases = {};
  for (const path of packages) {
    const alias = imports.get(path);
    if (alias === "." || alias === "_") throw new Error(`Go import: ${path} için adlandırılmış veya varsayılan import kullan.`);
    const defaultAlias = path.split("/").at(-1);
    let name = alias || defaultAlias;
    if (!alias) {
      for (let index = 2; occupied.has(name); index += 1) name = `${defaultAlias}${index}`;
      occupied.add(name);
      added.push(name === defaultAlias ? quote(path) : `${name} ${quote(path)}`);
    }
    aliases[path] = name;
  }
  const position = pkg.index + pkg[0].length;
  if (!added.length) return { script, aliases };
  const block = "\n\nimport (\n" + added.map((declaration) => "\t" + declaration).join("\n") + "\n)";
  return { script: script.slice(0, position) + block + "\n" + script.slice(position), aliases };
}

function goRequest(script, request) {
  const { method, target, baseKey, query, headers, body, multipart, expected, jsonField } = requestParts(request);
  const hasParams = /\{[^{}]+\}/u.test(target);
  const needsEnv = baseKey || hasParams || headers.some(({ variable }) => variable);
  const packages = ["net/http", "testing", "time"];
  if (needsEnv) packages.push("encoding/json", "os");
  if (jsonField) packages.push("encoding/json");
  if (baseKey || hasParams) packages.push("strings");
  if (hasParams || query.length) packages.push("net/url");
  if (body !== undefined) packages.push("strings");
  if (multipart) packages.push("bytes", "mime/multipart");
  const file = goImports(script.trim() ? script : "package api_test\n", new Set(packages));
  const alias = (path) => file.aliases[path];
  const name = uniqueName(script, `TestGenerated_${requestName(method, target)}`);
  const lines = [`func ${name}(t *${alias("testing")}.T) {`];
  if (needsEnv) lines.push(
    `\tfile, err := ${alias("os")}.Open(${alias("os")}.Getenv("GTS_TEST_ENV"))`,
    "\tif err != nil { t.Fatal(err) }",
    "\tdefer file.Close()",
    "\tvar env map[string]string",
    `\tif err := ${alias("encoding/json")}.NewDecoder(file).Decode(&env); err != nil { t.Fatal(err) }`,
    "",
  );
  lines.push(`\ttarget := ${baseKey ? `${alias("strings")}.TrimRight(env[${quote(baseKey)}], "/") + ` : ""}${quote(target)}`);
  for (const match of target.matchAll(/\{([^{}]+)\}/gu)) {
    const key = safeName(match[1]);
    lines.push(`\tif env[${quote(key)}] == "" { t.Fatal(${quote("Missing environment variable: " + key)}) }`);
    lines.push(`\ttarget = ${alias("strings")}.ReplaceAll(target, ${quote(match[0])}, ${alias("net/url")}.PathEscape(env[${quote(key)}]))`);
  }
  if (query.length) {
    lines.push(`\taddress, err := ${alias("net/url")}.Parse(target)`, "\tif err != nil { t.Fatal(err) }", "\tquery := address.Query()");
    for (const [key, value] of query) lines.push(`\tquery.Add(${quote(key)}, ${quote(value)})`);
    lines.push("\taddress.RawQuery = query.Encode()", "\ttarget = address.String()");
  }
  if (multipart) lines.push(
    `\tvar body ${alias("bytes")}.Buffer`,
    `\tform := ${alias("mime/multipart")}.NewWriter(&body)`,
    '\tpart, err := form.CreateFormFile("file", "example.txt")',
    "\tif err != nil { t.Fatal(err) }",
    '\tif _, err := part.Write([]byte("sample")); err != nil { t.Fatal(err) }',
    "\tif err := form.Close(); err != nil { t.Fatal(err) }",
  );
  const data = multipart ? "&body" : body === undefined ? "nil" : `${alias("strings")}.NewReader(${quote(body)})`;
  lines.push(`\treq, err := ${alias("net/http")}.NewRequest(${quote(method)}, target, ${data})`, "\tif err != nil { t.Fatal(err) }");
  if (multipart) lines.push('\treq.Header.Set("Content-Type", form.FormDataContentType())');
  else if (request.contentType && !headers.some(({ key }) => key.toLowerCase() === "content-type")) lines.push(`\treq.Header.Set("Content-Type", ${quote(request.contentType)})`);
  for (const { key, value, variable, prefix = "" } of headers) {
    if (variable) lines.push(`\tif env[${quote(variable)}] == "" { t.Fatal(${quote("Missing environment variable: " + variable)}) }`);
    lines.push(`\treq.Header.Add(${quote(key)}, ${variable ? `${quote(prefix)} + env[${quote(variable)}]` : quote(value)})`);
  }
  lines.push(
    `\tclient := &${alias("net/http")}.Client{Timeout: 15 * ${alias("time")}.Second}`,
  );
  if (request.retry) lines.push(
    `\tvar res *${alias("net/http")}.Response`,
    "\tfor attempt := 0; attempt < 3; attempt++ {",
    "\t\tres, err = client.Do(req)",
    "\t\tif err != nil { t.Fatal(err) }",
    `\t\tif res.StatusCode == ${expected} || attempt == 2 { break }`,
    "\t\tres.Body.Close()",
    `\t\t${alias("time")}.Sleep(${alias("time")}.Second)`,
    "\t}",
  );
  else lines.push(
    "\tres, err := client.Do(req)",
    "\tif err != nil { t.Fatal(err) }",
  );
  lines.push(
    "\tdefer res.Body.Close()",
    `\tif res.StatusCode != ${expected} { t.Fatalf("expected %d, got %d", ${expected}, res.StatusCode) }`,
  );
  if (jsonField) lines.push(
    "\tvar payload map[string]any",
    `\tif err := ${alias("encoding/json")}.NewDecoder(res.Body).Decode(&payload); err != nil { t.Fatal(err) }`,
    `\tif _, ok := payload[${quote(jsonField)}]; !ok { t.Fatal(${quote("Missing JSON field: " + jsonField)}) }`,
  );
  lines.push("}");
  return `${file.script.trimEnd()}\n\n${lines.join("\n")}\n`;
}
