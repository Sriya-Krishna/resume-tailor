// backend/server.js
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = require('docx');

const app = express();
app.use(cors());
app.use(express.json());

// ============ CONFIGURE THESE PATHS ============
const HOME = process.env.HOME || process.env.USERPROFILE;
const RESUME_PATH = path.join(HOME, 'Documents', 'resume.md');
const EXPORT_FOLDER = path.join(HOME, 'Documents', 'Resumes');
// ================================================

// Ensure export folder exists
if (!fs.existsSync(EXPORT_FOLDER)) {
  fs.mkdirSync(EXPORT_FOLDER, { recursive: true });
}

// GET /api/resume - Load resume from file
app.get('/api/resume', (req, res) => {
  try {
    if (fs.existsSync(RESUME_PATH)) {
      const content = fs.readFileSync(RESUME_PATH, 'utf-8');
      res.json({ content, path: RESUME_PATH });
    } else {
      // Return sample resume if file doesn't exist
      const sample = `# Your Name
**Email:** your.email@example.com | **Phone:** (555) 123-4567 | **LinkedIn:** linkedin.com/in/yourname

## Summary
Experienced software engineer with a passion for building scalable applications. Skilled in full-stack development with expertise in modern web technologies.

## Skills
Python, JavaScript, React, Node.js, SQL, Git, Docker

## Experience

### Senior Software Engineer | TechCorp Inc.
*January 2022 - Present*

- Led development of microservices architecture serving 1M+ users
- Implemented CI/CD pipelines reducing deployment time by 60%
- Mentored junior developers and conducted code reviews

### Software Engineer | StartupXYZ
*June 2019 - December 2021*

- Built React-based dashboard for real-time data visualization
- Developed RESTful APIs using Python and FastAPI

## Education

### Bachelor of Science in Computer Science
University of Technology | 2019

## Projects

### Open Source Contributions
- Contributed to popular open-source projects with 500+ GitHub stars`;

      res.json({ content: sample, path: `Sample (create ${RESUME_PATH})` });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/export - Convert markdown to Word
app.post('/api/export', async (req, res) => {
  try {
    const { markdown } = req.body;
    const children = [];
    const lines = markdown.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (!line.trim()) continue;

      // H1 - Name/Title (centered, large)
      if (line.startsWith('# ')) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line.slice(2), bold: true, size: 36 })],
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 }
        }));
      }
      // H2 - Section headers
      else if (line.startsWith('## ')) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line.slice(3), bold: true, size: 28, color: '2E74B5' })],
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 300, after: 100 },
          border: { bottom: { color: 'CCCCCC', space: 1, style: 'single', size: 6 } }
        }));
      }
      // H3 - Job titles
      else if (line.startsWith('### ')) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line.slice(4), bold: true, size: 24 })],
          spacing: { before: 200, after: 50 }
        }));
      }
      // Italic dates (*...*)
      else if (line.startsWith('*') && line.endsWith('*') && !line.startsWith('* ')) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line.slice(1, -1), italics: true, size: 20, color: '666666' })],
          spacing: { after: 100 }
        }));
      }
      // Bullet points
      else if (line.startsWith('- ') || line.startsWith('* ')) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line.slice(2), size: 22 })],
          bullet: { level: 0 },
          spacing: { after: 50 }
        }));
      }
      // Regular text with bold handling
      else {
        const textRuns = [];
        const parts = line.split(/(\*\*.*?\*\*)/g);

        for (const part of parts) {
          if (part.startsWith('**') && part.endsWith('**')) {
            textRuns.push(new TextRun({ text: part.slice(2, -2), bold: true, size: 22 }));
          } else if (part) {
            // Remove markdown links [text](url) -> text
            const cleaned = part.replace(/\[(.*?)\]\(.*?\)/g, '$1');
            textRuns.push(new TextRun({ text: cleaned, size: 22 }));
          }
        }

        if (textRuns.length > 0) {
          children.push(new Paragraph({
            children: textRuns,
            spacing: { after: 100 }
          }));
        }
      }
    }

    const doc = new Document({
      sections: [{ children }]
    });

    // Generate filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `Resume_${timestamp}.docx`;
    const filepath = path.join(EXPORT_FOLDER, filename);

    // Generate and save
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(filepath, buffer);

    res.json({ success: true, path: filepath, filename });
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/save - Save resume back to file
app.post('/api/save', (req, res) => {
  try {
    const { markdown } = req.body;
    fs.writeFileSync(RESUME_PATH, markdown, 'utf-8');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const PORT = 5001;
app.listen(PORT, () => {
  console.log(`\n📄 Resume Tailor Backend`);
  console.log(`   Server running at http://localhost:${PORT}`);
  console.log(`   Resume path: ${RESUME_PATH}`);
  console.log(`   Export folder: ${EXPORT_FOLDER}\n`);
});