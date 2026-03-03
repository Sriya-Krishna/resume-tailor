// src/App.jsx
import React, { useState, useEffect, useRef } from 'react';
import PizZip from 'pizzip';
import { saveAs } from 'file-saver';
import { compileLaTeX } from './latexEngine';
import './App.css';

const DEFAULT_KEYWORD_PROMPT = `Extract important technical skills, tools, frameworks from job descriptions. Return ONLY a JSON array of strings. Example: ["Python", "React", "AWS"]`;
const DEFAULT_SUMMARY_PROMPT = `Rewrite this resume summary to better match the job description. Stay truthful - don't invent skills or experience. Return ONLY the new summary text, no quotes or explanation.`;
function App() {
  const [jobDescription, setJobDescription] = useState('');
  const [keywords, setKeywords] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Load a resume (.docx or .tex) to get started');
  const [lmConnected, setLmConnected] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [modelIdentifier, setModelIdentifier] = useState('');
  const [keywordPrompt, setKeywordPrompt] = useState(DEFAULT_KEYWORD_PROMPT);
  const [summaryPrompt, setSummaryPrompt] = useState(DEFAULT_SUMMARY_PROMPT);

  const [originalZip, setOriginalZip] = useState(null);
  const [docXml, setDocXml] = useState('');
  const [docText, setDocText] = useState('');
  const [originalText, setOriginalText] = useState('');
  const [fileName, setFileName] = useState('');
  const [exportName, setExportName] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [fileType, setFileType] = useState(null); // 'docx' or 'tex'
  const [pdfUrl, setPdfUrl] = useState(null);
  const [showPdf, setShowPdf] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);

  const fileInputRef = useRef(null);
  const lmBaseRef = useRef(null); // null = not yet detected; 'local' or 'proxy'

  const lmFetchHeaders = (extra = {}) =>
    lmBaseRef.current === 'proxy'
      ? { 'ngrok-skip-browser-warning': '1', ...extra }
      : { ...extra };

  useEffect(() => { initLMStudio(); }, []);

  // Listen for JD from Chrome extension
  useEffect(() => {
    const handler = (event) => {
      if (event.data?.type === 'RESUME_TAILOR_JD' && event.data.jobDescription) {
        setJobDescription(event.data.jobDescription);
        setStatus('JD received from extension');
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const initLMStudio = async () => {
    const tryConnect = async (base, mode) => {
      const res = await fetch(`${base}/v1/models`,
        mode === 'proxy' ? { headers: { 'ngrok-skip-browser-warning': '1' } } : {}
      );
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!data.data?.length) throw new Error();
      return data.data[0].id;
    };

    // Try local LM Studio first; fall back to proxy (ngrok)
    for (const [base, mode] of [['http://localhost:1234', 'local'], ['', 'proxy']]) {
      try {
        const modelId = await tryConnect(base, mode);
        lmBaseRef.current = mode;
        setModelIdentifier(modelId);
        setLmConnected(true);
        setStatus(`✓ Connected: ${modelId}`);
        return;
      } catch {}
    }
    setStatus('LM Studio not connected');
  };

  const callLLM = async (messages, options = {}) => {
    const base = lmBaseRef.current === 'local' ? 'http://localhost:1234' : '';
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: lmFetchHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        model: modelIdentifier || 'local-model',
        messages,
        temperature: options.temperature || 0.7,
        max_tokens: options.maxTokens || 500
      })
    });
    if (!response.ok) throw new Error(`LM Studio error: ${response.status}`);
    const data = await response.json();
    return data.choices[0].message.content;
  };

  // Load resume file (.docx or .tex)
  const handleFileLoad = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const isTex = file.name.endsWith('.tex');
    const isDocx = file.name.endsWith('.docx');

    if (!isDocx && !isTex) {
      setStatus('Please select a .docx or .tex file');
      return;
    }

    setStatus('Loading...');
    try {
      if (isTex) {
        const text = await file.text();
        setFileType('tex');
        setOriginalZip(null);
        setFileName(file.name);
        setExportName(file.name.replace('.tex', '_tailored.tex'));
        setDocXml(text);
        setDocText(text);
        setOriginalText(text);

        console.log('=== LOADED LATEX DOCUMENT ===');
        console.log('Text preview:', text.slice(0, 500));
      } else {
        const arrayBuffer = await file.arrayBuffer();
        const zip = new PizZip(arrayBuffer);
        setFileType('docx');
        setOriginalZip(zip);
        setFileName(file.name);
        setExportName(file.name.replace('.docx', '_tailored.docx'));

        const xml = zip.file('word/document.xml').asText();
        setDocXml(xml);

        const text = extractTextFromXml(xml);
        setDocText(text);
        setOriginalText(text);

        console.log('=== LOADED DOCUMENT ===');
        console.log('Text preview:', text.slice(0, 500));
      }

      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      setPdfUrl(null);
      setShowPdf(false);

      setStatus(`Loaded: ${file.name}`);
    } catch (err) {
      setStatus('Error: ' + err.message);
      console.error(err);
    }
  };

  const extractTextFromXml = (xml) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const textNodes = doc.getElementsByTagName('w:t');

    let text = '';
    let lastPara = null;

    const getParentPara = (node) => {
      let current = node;
      while (current && current.parentNode) {
        if (current.nodeName === 'w:p') return current;
        current = current.parentNode;
      }
      return null;
    };

    for (let i = 0; i < textNodes.length; i++) {
      const node = textNodes[i];
      const para = getParentPara(node);

      if (para !== lastPara && lastPara !== null) {
        text += '\n';
      }
      text += node.textContent || '';
      lastPara = para;
    }

    return text;
  };

  const addKeywordsToLatex = (latex, keywordsToAdd) => {
    console.log('=== ADDING KEYWORDS TO LATEX ===');
    console.log('Keywords to add:', keywordsToAdd);

    // Find \section{Relevant Skills} or \section*{Skills} (case-insensitive)
    const sectionRegex = /\\section\*?\{[^}]*(?:relevant\s*skills|skills)[^}]*\}/i;
    const sectionMatch = sectionRegex.exec(latex);

    if (!sectionMatch) {
      console.log('Could not find Skills section in LaTeX!');
      return latex;
    }

    const sectionEnd = sectionMatch.index + sectionMatch[0].length;

    // Find the next \section{ or \end{document} after the skills section
    const restAfterSection = latex.slice(sectionEnd);
    const nextSectionMatch = restAfterSection.match(/\\section\*?\{|\\end\{document\}/);
    const sectionContentEnd = nextSectionMatch
      ? sectionEnd + nextSectionMatch.index
      : latex.length;

    const sectionContent = latex.slice(sectionEnd, sectionContentEnd);
    const appendText = ', ' + keywordsToAdd.join(', ');

    // Strategy 1: Find a "Relevant skills" row inside the section (e.g. in a tabularx)
    // Match the line containing "relevant skills" and find the end of its content
    const relevantLineRegex = /\\textbf\{[^}]*relevant\s*skills[^}]*\}[^\\]*?(&[^\n\\]*)/i;
    const relevantMatch = relevantLineRegex.exec(sectionContent);

    if (relevantMatch) {
      // Append after the cell content on the "Relevant skills" row
      const cellGroup = relevantMatch[1]; // the "& Git" part
      const cellEnd = sectionEnd + relevantMatch.index + relevantMatch[0].length;
      console.log(`Found "Relevant skills" row, appending after: "${cellGroup.trim()}"`);
      const newLatex = latex.slice(0, cellEnd) + appendText + latex.slice(cellEnd);
      console.log('LaTeX keywords added to Relevant skills row');
      return newLatex;
    }

    // Strategy 2: Find the last content line before \end{tabularx} or end of section
    const tabularEndMatch = sectionContent.match(/\\end\{tabularx\}/);
    if (tabularEndMatch) {
      // Insert before \end{tabularx}, at the end of the last content line
      const beforeTabularEnd = sectionContent.slice(0, tabularEndMatch.index).trimEnd();
      const insertAt = sectionEnd + beforeTabularEnd.length;
      console.log('Appending before \\end{tabularx}');
      const newLatex = latex.slice(0, insertAt) + appendText + latex.slice(insertAt);
      console.log('LaTeX keywords added before tabularx end');
      return newLatex;
    }

    // Strategy 3: Fallback — append at end of section content (before comments/whitespace)
    // Strip trailing comments and whitespace to avoid inserting after % lines
    const contentOnly = sectionContent.replace(/[\s%][^\n]*$/gm, '').trimEnd();
    const insertAt = sectionEnd + contentOnly.length;
    console.log('Fallback: appending at end of section content');
    const newLatex = latex.slice(0, insertAt) + appendText + latex.slice(insertAt);
    console.log('LaTeX keywords added successfully');
    return newLatex;
  };

  const replaceSummaryInLatex = (latex, newSummary) => {
    console.log('=== REPLACING SUMMARY IN LATEX ===');
    console.log('New summary:', newSummary);

    // Find \section{Summary} or \section*{Summary} (also About, Objective) — case-insensitive
    const sectionRegex = /\\section\*?\{[^}]*(?:summary|about|objective)[^}]*\}/i;
    const sectionMatch = sectionRegex.exec(latex);

    if (!sectionMatch) {
      console.log('Could not find Summary section in LaTeX!');
      return latex;
    }

    const sectionEnd = sectionMatch.index + sectionMatch[0].length;

    // Find the next \section{ or \end{document}
    const restAfterSection = latex.slice(sectionEnd);
    const nextSectionMatch = restAfterSection.match(/\\section\*?\{|\\end\{document\}/);
    const contentEnd = nextSectionMatch
      ? sectionEnd + nextSectionMatch.index
      : latex.length;

    // Replace the content between the heading and the next section
    const newLatex = latex.slice(0, sectionEnd) +
      '\n' + newSummary + '\n\n' +
      latex.slice(contentEnd);

    console.log('LaTeX summary replaced successfully');
    return newLatex;
  };

  const addKeywordsToXml = (xml, keywordsToAdd) => {
    console.log('=== ADDING KEYWORDS ===');
    console.log('Keywords to add:', keywordsToAdd);

    // Simple approach: find "Skills" text and append to it
    // Word XML: <w:t>Skills</w:t> or skills content in nearby <w:t> tags

    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const textNodes = doc.getElementsByTagName('w:t');

    let skillsParaIndex = -1;
    let skillsContentNode = null;

    // Find Skills section
    for (let i = 0; i < textNodes.length; i++) {
      const text = textNodes[i].textContent || '';
      if (text.toLowerCase().includes('relevant skills')) {
        console.log(`Found "Skills" at index ${i}: "${text}"`);
        skillsParaIndex = i;

        // Look for content in the same paragraph or next few nodes
        // The skills list might be in the same <w:t> or subsequent ones
        for (let j = i; j < Math.min(i + 20, textNodes.length); j++) {
          const nodeText = textNodes[j].textContent || '';
          // Look for a node that has comma-separated skills or is after "Skills" heading
          if (j > i && nodeText.length > 10 && !nodeText.toLowerCase().includes('experience') && !nodeText.toLowerCase().includes('education')) {
            skillsContentNode = textNodes[j];
            console.log(`Found skills content at index ${j}: "${nodeText}"`);
            break;
          }
        }
        break;
      }
    }

    if (skillsContentNode) {
      // Append keywords to existing skills content
      const currentText = skillsContentNode.textContent || '';
      const separator = currentText.trim().endsWith(',') ? ' ' : ', ';
      skillsContentNode.textContent = currentText + separator + keywordsToAdd.join(', ');
      console.log('Updated skills to:', skillsContentNode.textContent);
    } else if (skillsParaIndex >= 0 && textNodes[skillsParaIndex]) {
      // Append to the Skills heading itself
      const node = textNodes[skillsParaIndex];
      const currentText = node.textContent || '';
      if (currentText.toLowerCase().trim() === 'relevant skills') {
        // It's just the heading, append after it
        node.textContent = currentText + ': ' + keywordsToAdd.join(', ');
      } else {
        // Skills heading has content, append
        node.textContent = currentText + ', ' + keywordsToAdd.join(', ');
      }
      console.log('Updated skills node to:', node.textContent);
    } else {
      console.log('Could not find Skills section!');
      return xml; // Return unchanged
    }

    const serializer = new XMLSerializer();
    const newXml = serializer.serializeToString(doc);
    console.log('XML updated successfully');
    return newXml;
  };

  const replaceSummaryInXml = (xml, newSummary) => {
    console.log('=== REPLACING SUMMARY ===');
    console.log('New summary:', newSummary);

    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const textNodes = doc.getElementsByTagName('w:t');

    let summaryIndex = -1;
    let summaryContentNode = null;

    // Find Summary section
    for (let i = 0; i < textNodes.length; i++) {
      const text = (textNodes[i].textContent || '').toLowerCase();
      if (text.includes('summary') || text.includes('about') || text.includes('objective')) {
        console.log(`Found summary heading at index ${i}: "${textNodes[i].textContent}"`);
        summaryIndex = i;

        // Find the content paragraph (usually the next substantial text)
        for (let j = i + 1; j < Math.min(i + 15, textNodes.length); j++) {
          const nodeText = textNodes[j].textContent || '';
          const nodeLower = nodeText.toLowerCase();

          // Skip if it's another section heading
          if (nodeLower.includes('skills') || nodeLower.includes('experience') ||
              nodeLower.includes('education') || nodeLower.includes('projects')) {
            break;
          }

          // Found content (more than just whitespace or punctuation)
          if (nodeText.trim().length > 20) {
            summaryContentNode = textNodes[j];
            console.log(`Found summary content at index ${j}: "${nodeText.slice(0, 50)}..."`);
            break;
          }
        }
        break;
      }
    }

    if (summaryContentNode) {
      summaryContentNode.textContent = newSummary;
      console.log('Summary replaced successfully');
    } else {
      console.log('Could not find summary content to replace!');
      return xml;
    }

    const serializer = new XMLSerializer();
    return serializer.serializeToString(doc);
  };

  // Sync text edits back to XML
  const syncTextToXml = (currentText, xml) => {
    console.log('=== SYNCING TEXT TO XML ===');

    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const textNodes = doc.getElementsByTagName('w:t');

    // Split current text into lines/segments
    const currentLines = currentText.split('\n').filter(l => l.trim());
    const originalLines = originalText.split('\n').filter(l => l.trim());

    // Find changed lines
    const changes = [];
    for (let i = 0; i < Math.max(currentLines.length, originalLines.length); i++) {
      const orig = originalLines[i] || '';
      const curr = currentLines[i] || '';
      if (orig !== curr && orig.trim()) {
        changes.push({ original: orig.trim(), replacement: curr.trim() });
      }
    }

    console.log('Changes detected:', changes);

    // Apply changes to XML
    for (const change of changes) {
      if (!change.original || !change.replacement) continue;

      // Find and replace in text nodes
      for (let i = 0; i < textNodes.length; i++) {
        const nodeText = textNodes[i].textContent || '';
        if (nodeText.includes(change.original)) {
          textNodes[i].textContent = nodeText.replace(change.original, change.replacement);
          console.log(`Replaced: "${change.original}" → "${change.replacement}"`);
        }
      }
    }

    // Also handle complete line replacements by matching partial content
    for (const change of changes) {
      if (!change.original || change.original.length < 10) continue;

      // Try to find nodes containing significant portions of the original text
      for (let i = 0; i < textNodes.length; i++) {
        const nodeText = textNodes[i].textContent || '';
        // If node text is similar to original (contained in or contains)
        if (nodeText.length > 20 && change.original.includes(nodeText.trim())) {
          // This node was part of the original line, update it
          textNodes[i].textContent = change.replacement;
          console.log(`Full replace in node: "${nodeText}" → "${change.replacement}"`);
          break; // Only replace once
        }
      }
    }

    const serializer = new XMLSerializer();
    return serializer.serializeToString(doc);
  };

  const extractKeywords = async () => {
    if (!jobDescription.trim()) { setStatus('Enter a job description first'); return; }
    if (!lmConnected) { setStatus('Connect to LM Studio first'); return; }
    if (!docText) { setStatus('Load a resume first'); return; }

    setIsLoading(true);
    setStatus('Extracting keywords...');
    try {
      const content = await callLLM([
        { role: 'system', content: keywordPrompt },
        { role: 'user', content: `Job description:\n\n${jobDescription}` }
      ], { temperature: 0.3 });

      const match = content.match(/\[[\s\S]*?\]/);
      if (match) {
        const allKeywords = JSON.parse(match[0]);
        const resumeLower = docText.toLowerCase();
        const missing = allKeywords.filter(kw => !resumeLower.includes(kw.toLowerCase()));
        setKeywords(missing);
        setStatus(`Found ${missing.length} missing keywords`);
      }
    } catch (err) { setStatus('Error: ' + err.message); }
    setIsLoading(false);
  };

  const addKeyword = (keyword) => {
    if (!docText) return;

    try {
      if (fileType === 'tex') {
        const newLatex = addKeywordsToLatex(docXml, [keyword]);
        setDocXml(newLatex);
        setDocText(newLatex);
      } else {
        const newXml = addKeywordsToXml(docXml, [keyword]);
        setDocXml(newXml);
        setDocText(extractTextFromXml(newXml));
      }
      setKeywords(keywords.filter(k => k !== keyword));
      setShowPdf(false);
      if (pdfUrl) { URL.revokeObjectURL(pdfUrl); setPdfUrl(null); }
      setStatus(`Added "${keyword}"`);
    } catch (err) {
      setStatus('Error: ' + err.message);
      console.error(err);
    }
  };

  const addAllKeywords = () => {
    if (!docText || keywords.length === 0) return;

    try {
      if (fileType === 'tex') {
        const newLatex = addKeywordsToLatex(docXml, keywords);
        setDocXml(newLatex);
        setDocText(newLatex);
      } else {
        const newXml = addKeywordsToXml(docXml, keywords);
        setDocXml(newXml);
        setDocText(extractTextFromXml(newXml));
      }
      setShowPdf(false);
      if (pdfUrl) { URL.revokeObjectURL(pdfUrl); setPdfUrl(null); }
      setStatus(`Added ${keywords.length} keywords`);
      setKeywords([]);
    } catch (err) {
      setStatus('Error: ' + err.message);
      console.error(err);
    }
  };

  const tailorSummary = async () => {
    if (!jobDescription.trim()) { setStatus('Enter a job description first'); return; }
    if (!lmConnected) { setStatus('Connect to LM Studio first'); return; }
    if (!docText) { setStatus('Load a resume first'); return; }

    setIsLoading(true);
    setStatus('Generating new summary...');
    try {
      const summaryMatch = docText.match(/(?:Summary|Professional Summary|About|Objective)\s*\n?([^\n]+(?:\n(?![A-Z][a-z]+\s*\n)[^\n]+)*)/i);
      const currentSummary = summaryMatch ? summaryMatch[1].trim() : docText.slice(0, 500);

      const newSummary = await callLLM([
        { role: 'system', content: summaryPrompt },
        { role: 'user', content: `Current summary:\n${currentSummary}\n\nJob description:\n${jobDescription}` }
      ], { temperature: 0.7, maxTokens: 300 });

      const cleanSummary = newSummary.replace(/^["']|["']$/g, '').trim();

      if (fileType === 'tex') {
        const newLatex = replaceSummaryInLatex(docXml, cleanSummary);
        setDocXml(newLatex);
        setDocText(newLatex);
      } else {
        const newXml = replaceSummaryInXml(docXml, cleanSummary);
        setDocXml(newXml);
        setDocText(extractTextFromXml(newXml));
      }
      setShowPdf(false);
      if (pdfUrl) { URL.revokeObjectURL(pdfUrl); setPdfUrl(null); }
      setStatus('Summary updated!');
    } catch (err) {
      setStatus('Error: ' + err.message);
      console.error(err);
    }
    setIsLoading(false);
  };

  const exportToLatex = () => {
    if (!docText) { setStatus('No document loaded'); return; }

    try {
      console.log('=== EXPORTING LATEX ===');
      const blob = new Blob([docText], { type: 'text/x-tex' });
      const finalName = exportName.endsWith('.tex') ? exportName : exportName + '.tex';
      saveAs(blob, finalName);
      setStatus(`Downloaded: ${finalName}`);
    } catch (err) {
      setStatus('Export error: ' + err.message);
      console.error(err);
    }
  };

  const exportToPdf = async () => {
    if (!docText) { setStatus('No document loaded'); return; }

    setIsCompiling(true);
    setStatus('Compiling PDF...');
    try {
      const result = await compileLaTeX(docText);
      if (result.pdf) {
        const blob = new Blob([result.pdf], { type: 'application/pdf' });
        const pdfName = (exportName.endsWith('.tex') ? exportName.slice(0, -4) : exportName) + '.pdf';
        saveAs(blob, pdfName);
        setStatus(`Downloaded: ${pdfName}`);
      } else {
        const logExcerpt = (result.log || 'Unknown error').slice(-200);
        setStatus(`PDF compilation failed: ${logExcerpt}`);
      }
    } catch (err) {
      setStatus('PDF export error: ' + err.message);
      console.error(err);
    }
    setIsCompiling(false);
  };

  const exportToWord = () => {
    if (!originalZip || !docXml) { setStatus('No document loaded'); return; }

    try {
      console.log('=== EXPORTING ===');

      // Sync any text edits to XML first
      let finalXml = docXml;
      if (docText !== originalText) {
        finalXml = syncTextToXml(docText, docXml);
      }

      // Clone the original zip
      const newZip = new PizZip(originalZip.generate({ type: 'arraybuffer' }));

      // Update the document.xml with our modified version
      newZip.file('word/document.xml', finalXml);

      console.log('Updated document.xml in zip');

      const blob = newZip.generate({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });

      const finalName = exportName.endsWith('.docx') ? exportName : exportName + '.docx';
      saveAs(blob, finalName);
      setStatus(`Downloaded: ${finalName}`);
    } catch (err) {
      setStatus('Export error: ' + err.message);
      console.error(err);
    }
  };

  const exportResume = () => {
    if (fileType === 'tex') {
      exportToLatex();
    } else {
      exportToWord();
    }
  };

  const compileAndPreview = async () => {
    if (showPdf) {
      setShowPdf(false);
      return;
    }
    if (!docText) return;

    setIsCompiling(true);
    setStatus('Compiling LaTeX...');
    try {
      const result = await compileLaTeX(docText);
      if (result.pdf) {
        if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        const blob = new Blob([result.pdf], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        setPdfUrl(url);
        setShowPdf(true);
        setStatus('PDF compiled successfully');
      } else {
        const logExcerpt = (result.log || 'Unknown error').slice(-200);
        setStatus(`Compilation failed: ${logExcerpt}`);
      }
    } catch (err) {
      setStatus('Compilation error: ' + err.message);
      console.error(err);
    }
    setIsCompiling(false);
  };

  return (
    <div className="app">
      <header className="header">
        <h1>Resume Tailor</h1>
        <div className="header-controls">
          <button className="settings-btn" onClick={() => setShowSettings(!showSettings)}>⚙</button>
          <span className={`status ${lmConnected ? 'connected' : ''}`}>{status}</span>
        </div>
      </header>

      {showSettings && (
        <div className="settings-panel">
          <div className="setting-group">
            <label>Model:</label>
            <input type="text" value={modelIdentifier} onChange={(e) => setModelIdentifier(e.target.value)} />
          </div>
          <div className="setting-group">
            <label>Keyword Prompt:</label>
            <textarea value={keywordPrompt} onChange={(e) => setKeywordPrompt(e.target.value)} rows={6} />
          </div>
          <div className="setting-group">
            <label>Summary Prompt:</label>
            <textarea value={summaryPrompt} onChange={(e) => setSummaryPrompt(e.target.value)} rows={6} />
          </div>
        </div>
      )}

      <div className="main-container">
        <div className="panel jd-panel">
          <h2>Job Description</h2>
          <textarea
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            placeholder="Paste job description here..."
            className="jd-input"
          />
          <div className="button-group">
            <button onClick={extractKeywords} disabled={isLoading || !lmConnected || !docText}>
              Extract Keywords
            </button>
            <button onClick={tailorSummary} disabled={isLoading || !lmConnected || !docText}>
              Tailor Summary
            </button>
          </div>

          {keywords.length > 0 && (
            <div className="keywords-box">
              <div className="keywords-header">
                <h3>Missing Keywords</h3>
                <button onClick={addAllKeywords} className="small">Add All</button>
              </div>
              <div className="keywords-container">
                {keywords.map((kw, i) => (
                  <button key={i} className="keyword-btn" onClick={() => addKeyword(kw)}>Add {kw}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="panel resume-panel">
          <div className="resume-header">
            <h2>Resume</h2>
            <div className="resume-controls">
              <input type="file" accept=".docx,.tex" ref={fileInputRef} onChange={handleFileLoad} style={{ display: 'none' }} />
              <button onClick={() => fileInputRef.current?.click()} className="small">Load Resume</button>
              <button onClick={() => { setIsEditing(!isEditing); if (!isEditing) setShowPdf(false); }} className={`small ${isEditing ? 'active' : 'secondary'}`} disabled={!docText}>
                {isEditing ? 'Editing' : 'Edit Mode'}
              </button>
              {fileType === 'tex' && (
                <button onClick={compileAndPreview} className="small secondary" disabled={isCompiling || !docText}>
                  {isCompiling ? 'Compiling...' : showPdf ? 'View Source' : 'Preview PDF'}
                </button>
              )}
            </div>
          </div>

          {docText && (
            <div className="export-row">
              <input
                type="text"
                value={exportName}
                onChange={(e) => setExportName(e.target.value)}
                className="filename-input"
                placeholder={fileType === 'tex' ? 'filename.tex' : 'filename.docx'}
              />
              <button onClick={exportResume} className="primary">
                {fileType === 'tex' ? 'Export TEX' : 'Export DOCX'}
              </button>
              {fileType === 'tex' && (
                <button onClick={exportToPdf} className="primary" disabled={isCompiling}>
                  {isCompiling ? 'Compiling...' : 'Export PDF'}
                </button>
              )}
            </div>
          )}

          <div className="resume-preview">
            {docText ? (
              showPdf && pdfUrl ? (
                <iframe src={pdfUrl} className="pdf-preview" title="PDF Preview" />
              ) : isEditing ? (
                <textarea
                  value={docText}
                  onChange={(e) => {
                    setDocText(e.target.value);
                    if (fileType === 'tex') setDocXml(e.target.value);
                    setShowPdf(false);
                    if (pdfUrl) { URL.revokeObjectURL(pdfUrl); setPdfUrl(null); }
                  }}
                  className="resume-edit-area"
                />
              ) : (
                <pre>{docText}</pre>
              )
            ) : (
              <p className="placeholder">Load a resume (.docx or .tex) to get started</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
