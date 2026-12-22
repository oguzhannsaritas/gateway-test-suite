import { nativeRequestToScript } from "./native-request.js";

const pythonStarter = `import unittest
from urllib.request import urlopen

class CoreTests(unittest.TestCase):
    def test_health(self):
        with urlopen(env["core_url"].rstrip("/") + "/system/health", timeout=15) as response:
            self.assertEqual(response.status, 200)
`;

const goStarter = `package api_test

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func TestHealth(t *testing.T) {
	file, err := os.Open(os.Getenv("GTS_TEST_ENV"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	var env map[string]string
	if err := json.NewDecoder(file).Decode(&env); err != nil {
		t.Fatal(err)
	}

	client := &http.Client{Timeout: 15 * time.Second}
	res, err := client.Get(strings.TrimRight(env["edge_url"], "/") + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", res.StatusCode)
	}
}
`;

const bearer = (variable) => ({ key: "Authorization", variable, prefix: "Bearer " });
const snippets = [
  { label: "Test", request: { method: "GET", baseKey: "core_url", target: "/system/health" } },
  { label: "Yetkili istek", request: { method: "GET", baseKey: "core_url", target: "/users/me", headers: [bearer("token")] } },
  { label: "Secret key istemcisi", request: { method: "GET", baseKey: "public_url", target: "/apps", headers: [bearer("public_secret_key")] } },
  { label: "POST + gövde", request: { method: "POST", baseKey: "core_url", target: "/yol", body: '{"name":"example"}', contentType: "application/json", expected: 201 } },
  { label: "Hata zarfı", request: { method: "GET", baseKey: "core_url", target: "/applications", headers: [bearer("token")], query: [["pageSize", "500"]], expected: 422, jsonField: "errors" } },
  { label: "Sayfalama", request: { method: "GET", baseKey: "core_url", target: "/applications", headers: [bearer("token")], query: [["pageNumber", "1"], ["pageSize", "10"]], jsonField: "pagingMetadata" } },
  { label: "Sonucu bekle (retry)", request: { method: "GET", baseKey: "core_url", target: "/system/health", retry: true } },
  { label: "Dosya yükleme", request: { method: "POST", baseKey: "core_url", target: "/upload", headers: [bearer("token")], multipart: true } },
];

function addSnippet(language) {
  return (script, { request }) => nativeRequestToScript(language, script, request);
}

export const nativeScript = {
  python: {
    starter: pythonStarter,
    framework: "unittest",
    snippets,
    addSnippet: addSnippet("python"),
    reference: [
      ["unittest.TestCase", "Her test metodu sonuçta ayrı görünür."],
      ['env["core_url"]', "Seçili ortamın ve testin değişkenleri."],
      ["urllib.request.Request(url, data, headers, method)", "HTTP isteğinin metodunu, gövdesini ve başlıklarını tanımlar."],
      ["urllib.request.urlopen(request, timeout=15)", "İsteği gönderir. 4xx ve 5xx yanıtları HTTPError üzerinden okunur."],
      ["json.load(response)", "Yanıt gövdesini JSON olarak okur."],
      ["self.assertEqual(actual, expected)", "Sonucu beklenen değerle karşılaştırır."],
    ],
    variable: (key) => `env[${JSON.stringify(key)}]`,
  },
  go: {
    starter: goStarter,
    framework: "testing",
    snippets,
    addSnippet: addSnippet("go"),
    reference: [
      ["func TestExample(t *testing.T)", "Her test metodu sonuçta ayrı görünür."],
      ['os.Getenv("GTS_TEST_ENV")', "Ortam değişkenlerini içeren JSON dosyasının yolu."],
      ["http.NewRequest(method, url, body) · req.Header.Set(name, value)", "HTTP isteğinin metodunu, gövdesini ve başlıklarını tanımlar."],
      ["client.Do(req) · defer res.Body.Close()", "İsteği gönderir ve yanıt gövdesini iş bitince kapatır."],
      ["json.NewDecoder(res.Body).Decode(&payload)", "Yanıt gövdesini JSON olarak okur."],
      ['t.Fatalf("expected %d, got %d", expected, actual)', "Doğrulama başarısızsa testi durdurur."],
    ],
    variable: (key) => `env[${JSON.stringify(key)}]`,
  },
};

