import { IncorrectAnswer } from "../types";
import { jsPDF } from "jspdf";

export const AVATARS = ['🚀', '🌟', '🤖', '👾', '🧠', '💡', '🎯', '🏆', '🎩', '👑', '😎', '🤓'];

export const QUIZ_SOURCES = {
  math: {
    label: "🧮 Math Challenge",
    subtopics: {
      number_system: { label: "Number System", url: "https://raw.githubusercontent.com/TheaskAI/anm/refs/heads/main/numbersystem.json" },
      algebra: { label: "Algebra Foundations", url: "https://raw.githubusercontent.com/TheaskAI/anm/refs/heads/main/gs.json" }, // Reusing for demo
    }
  },
  english: {
    label: "📚 Vocabulary Battle",
    subtopics: {
      grid: { label: "Word Grid", url: "https://raw.githubusercontent.com/TheaskAI/anm/refs/heads/main/Grid.json" },
      general: { label: "Grammar Basics", url: "https://raw.githubusercontent.com/TheaskAI/anm/refs/heads/main/Grid.json" }
    }
  },
  gs: {
    label: "🌍 General Science",
    subtopics: {
      basic: { label: "General Science", url: "https://raw.githubusercontent.com/TheaskAI/anm/refs/heads/main/gs.json" }
    }
  },
  custom: {
    label: "🔗 Custom JSON URL",
    subtopics: {
      manual: { label: "Manual Input", url: "" }
    }
  }
};

export const fetchQuizData = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Failed to fetch quiz");
  return response.json();
};

export const renderMath = () => {
  if ((window as any).MathJax && (window as any).MathJax.typesetPromise) {
    (window as any).MathJax.typesetPromise();
  }
};

export const generatePDF = (incorrectAnswers: IncorrectAnswer[]) => {
  const doc = new jsPDF();
  let yPos = 20;

  doc.setFontSize(18);
  doc.text("DuelLearn - Review", 105, 15, { align: 'center' });
  doc.setFontSize(12);

  incorrectAnswers.forEach((item, index) => {
    if (yPos > 270) {
      doc.addPage();
      yPos = 20;
    }
    const qText = `Q${index + 1}: ${item.question}`;
    const lines = doc.splitTextToSize(qText, 180);
    doc.text(lines, 15, yPos);
    yPos += (lines.length * 5) + 5;
    
    doc.setTextColor(200, 0, 0);
    doc.text(`Your: ${item.yourAnswer}`, 20, yPos);
    yPos += 6;
    
    doc.setTextColor(0, 150, 0);
    doc.text(`Correct: ${item.answer}`, 20, yPos);
    doc.setTextColor(0, 0, 0);
    yPos += 6;

    if (item.explanation) {
       const expLines = doc.splitTextToSize(`Exp: ${item.explanation}`, 170);
       doc.setFontSize(10);
       doc.text(expLines, 20, yPos);
       doc.setFontSize(12);
       yPos += (expLines.length * 5) + 5;
    }
    yPos += 5;
  });

  const fileName = `DuelLearn-Review-${Date.now()}.pdf`;
  if ((window as any).Sketchware && (window as any).Sketchware.savePdf) {
    (window as any).Sketchware.savePdf(doc.output('datauristring'), fileName);
  } else {
    doc.save(fileName);
  }
};