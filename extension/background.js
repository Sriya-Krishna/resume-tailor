const LM_STUDIO_BASE = 'https://petticoated-annita-superactively.ngrok-free.dev';
const FRONTEND_URL = 'https://petticoated-annita-superactively.ngrok-free.dev';

const JD_EXTRACT_PROMPT = `Extract the job description from this web page content.
Return ONLY the job description text including the role title, responsibilities, requirements, and qualifications.
Strip out navigation, ads, footers, and unrelated content.
Do not add commentary or formatting — just the clean job description text.`;

let cachedModelId = null;

async function getModelId() {
  if (cachedModelId) return cachedModelId;

  const res = await fetch(`${LM_STUDIO_BASE}/v1/models`, {
    headers: { 'ngrok-skip-browser-warning': '1' }
  });
  if (!res.ok) throw new Error('LM Studio not running');

  const data = await res.json();
  if (!data.data?.length) throw new Error('No model loaded in LM Studio');

  cachedModelId = data.data[0].id;
  return cachedModelId;
}

async function callLLM(messages, maxTokens = 2000) {
  const model = await getModelId();

  const res = await fetch(`${LM_STUDIO_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: maxTokens
    })
  });

  if (!res.ok) throw new Error(`LM Studio error: ${res.status}`);

  const data = await res.json();
  return data.choices[0].message.content;
}

async function findOrOpenFrontendTab() {
  const tabs = await chrome.tabs.query({ url: `${FRONTEND_URL}/*` });

  if (tabs.length > 0) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return tab;
  }

  // Open a new tab and wait for it to finish loading
  const newTab = await chrome.tabs.create({ url: FRONTEND_URL });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Frontend tab took too long to load'));
    }, 15000);

    function listener(tabId, changeInfo) {
      if (tabId === newTab.id && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        clearTimeout(timeout);
        resolve(newTab);
      }
    }

    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function sendJDToFrontend(tab, jobDescription) {
  // Small delay to ensure React has mounted if tab was just opened
  await new Promise(r => setTimeout(r, 500));

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: (jd) => {
      window.postMessage({ type: 'RESUME_TAILOR_JD', jobDescription: jd }, '*');
    },
    args: [jobDescription]
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action !== 'processJD') return;

  (async () => {
    try {
      // Step 1: Send page text to LM Studio to extract JD
      const jobDescription = await callLLM([
        { role: 'system', content: JD_EXTRACT_PROMPT },
        { role: 'user', content: message.pageText.slice(0, 8000) }
      ]);

      // Step 2: Find or open the frontend tab
      const frontendTab = await findOrOpenFrontendTab();

      // Step 3: Send the JD to the frontend
      await sendJDToFrontend(frontendTab, jobDescription.trim());

      sendResponse({ success: true });
    } catch (err) {
      sendResponse({ error: err.message });
    }
  })();

  return true; // keep message channel open for async response
});
