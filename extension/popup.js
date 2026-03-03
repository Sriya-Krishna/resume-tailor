const btn = document.getElementById('extractBtn');
const statusEl = document.getElementById('status');
const lmDot = document.getElementById('lmDot');
const lmLabel = document.getElementById('lmLabel');

async function checkLMStudio() {
  try {
    const res = await fetch('https://petticoated-annita-superactively.ngrok-free.dev/v1/models', {
      headers: { 'ngrok-skip-browser-warning': '1' }
    });
    if (res.ok) {
      const data = await res.json();
      const model = data.data?.[0]?.id;
      lmDot.className = 'dot connected';
      lmLabel.textContent = model || 'LM Studio connected';
      btn.disabled = false;
    } else {
      throw new Error();
    }
  } catch {
    lmDot.className = 'dot disconnected';
    lmLabel.textContent = 'LM Studio not reachable';
    btn.disabled = true;
  }
}

checkLMStudio();

function setStatus(text, type = '') {
  statusEl.textContent = text;
  statusEl.className = type;
}

btn.addEventListener('click', async () => {
  btn.disabled = true;
  setStatus('Extracting page text...');

  try {
    // Extract page text here in the popup (has activeTab user-gesture context)
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab) throw new Error('No active tab found');

    const results = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: () => document.body.innerText
    });

    const pageText = results[0]?.result;
    if (!pageText || pageText.trim().length < 50) {
      throw new Error('No meaningful text found on page');
    }

    setStatus('Sending to LM Studio...');

    // Hand off text to background for LLM processing + frontend delivery
    const response = await chrome.runtime.sendMessage({
      action: 'processJD',
      pageText
    });

    if (response.error) {
      setStatus(response.error, 'error');
    } else {
      setStatus('JD sent to Resume Tailor!', 'success');
    }
  } catch (err) {
    setStatus('Error: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});
