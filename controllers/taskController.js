const fs = require('fs');
const path = require('path');
const Task = require('../models/Task');
const Activity = require('../models/Activity');
const { UPLOADS_DIR } = require('../config/constants');

const logActivity = async ({ action, message, task, user }) => {
  try {
    await Activity.create({
      action,
      message,
      taskId: task?._id || null,
      taskTitle: task?.title || '',
      userId: user._id,
      userEmail: user.email,
    });
  } catch (err) {
    console.error('Activity log error:', err.message);
  }
};

const removeFileFromDisk = (filename) => {
  if (!filename) return;
  const filePath = path.join(UPLOADS_DIR, filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

async function callGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch {
    return null;
  }
}

exports.getTasks = async (req, res, next) => {
  try {
    const { status, priority, search } = req.query;
    const filter = {};

    if (status && status !== 'All') {
      filter.status = status;
    }
    if (priority && priority !== 'All') {
      filter.priority = priority;
    }
    if (search && search.trim()) {
      filter.$or = [
        { title: { $regex: search.trim(), $options: 'i' } },
        { description: { $regex: search.trim(), $options: 'i' } },
      ];
    }

    const tasks = await Task.find(filter).sort({ createdAt: -1 });
    const activities = await Activity.find().sort({ createdAt: -1 }).limit(20);

    return res.status(200).json({ tasks, activities });
  } catch (err) {
    next(err);
  }
};

exports.createTask = async (req, res, next) => {
  try {
    const { title, description, status, priority, dueDate } = req.body;

    if (!title || title.trim().length < 3 || title.trim().length > 120) {
      return res.status(400).json({ message: 'Title must be 3-120 characters' });
    }

    const task = await Task.create({
      title: title.trim(),
      description: description || '',
      status: status || 'To do',
      priority: priority || 'Medium',
      dueDate: dueDate || null,
      createdBy: req.user._id,
    });

    await logActivity({
      action: 'created',
      message: `Created "${task.title}" (${task.status})`,
      task,
      user: req.user,
    });

    return res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
};

exports.getTaskById = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }
    return res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
};

exports.updateTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const prevStatus = task.status;
    const { title, description, status, priority, dueDate } = req.body;

    if (title !== undefined) {
      if (title.trim().length < 3 || title.trim().length > 120) {
        return res.status(400).json({ message: 'Title must be 3-120 characters' });
      }
      task.title = title.trim();
    }
    if (description !== undefined) task.description = description;
    if (status !== undefined) task.status = status;
    if (priority !== undefined) task.priority = priority;
    if (dueDate !== undefined) task.dueDate = dueDate || null;

    await task.save();

    if (status && status !== prevStatus) {
      await logActivity({
        action: 'status_changed',
        message: `Moved "${task.title}" from ${prevStatus} to ${task.status}`,
        task,
        user: req.user,
      });
    } else {
      await logActivity({
        action: 'updated',
        message: `Updated "${task.title}"`,
        task,
        user: req.user,
      });
    }

    return res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
};

exports.deleteTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    for (const att of task.attachments) {
      removeFileFromDisk(att.filename);
    }

    await task.deleteOne();

    await logActivity({
      action: 'deleted',
      message: `Deleted "${task.title}"`,
      task,
      user: req.user,
    });

    return res.status(200).json({ message: 'Task deleted successfully' });
  } catch (err) {
    next(err);
  }
};

exports.uploadAttachment = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      if (req.file) removeFileFromDisk(req.file.filename);
      return res.status(404).json({ message: 'Task not found' });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const attachment = {
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      url: `/uploads/${req.file.filename}`,
    };

    task.attachments.push(attachment);
    await task.save();

    await logActivity({
      action: 'attachment_added',
      message: `Attached "${attachment.originalName}" to "${task.title}"`,
      task,
      user: req.user,
    });

    const savedAttachment = task.attachments[task.attachments.length - 1];
    return res.status(201).json({ task, attachment: savedAttachment });
  } catch (err) {
    if (req.file) removeFileFromDisk(req.file.filename);
    next(err);
  }
};

exports.deleteAttachment = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const attachment = task.attachments.id(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ message: 'Attachment not found' });
    }

    const originalName = attachment.originalName;
    removeFileFromDisk(attachment.filename);
    attachment.deleteOne();
    await task.save();

    await logActivity({
      action: 'attachment_removed',
      message: `Removed "${originalName}" from "${task.title}"`,
      task,
      user: req.user,
    });

    return res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
};

exports.summarizeTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const attachmentNames = task.attachments.map((a) => a.originalName).join(', ') || 'None';
    const prompt = `Summarize this workspace task in 2-3 concise sentences for an engineering team:\nTitle: ${task.title}\nStatus: ${task.status}\nPriority: ${task.priority}\nDescription: ${task.description || 'No description provided.'}\nAttachments: ${attachmentNames}`;

    let summary = await callGemini(prompt);
    if (!summary) {
      summary = `Task "${task.title}" is currently ${task.status} with ${task.priority} priority.${
        task.description ? ` Scope: ${task.description.slice(0, 140)}${task.description.length > 140 ? '...' : ''}` : ''
      } Attached assets: ${attachmentNames}.`;
    }

    task.aiSummary = summary;
    await task.save();

    return res.status(200).json({ summary, task });
  } catch (err) {
    next(err);
  }
};

exports.askTaskDocuments = async (req, res, next) => {
  try {
    const { question } = req.body;
    if (!question || !question.trim()) {
      return res.status(400).json({ message: 'Question is required' });
    }

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const sources = task.attachments.map((a) => a.originalName);
    const sourceList = sources.length > 0 ? sources.join(', ') : 'Task description';

    const prompt = `Answer the user's question concisely based on this task context.\nTask Title: ${task.title}\nStatus: ${task.status}, Priority: ${task.priority}\nDescription: ${task.description || 'None'}\nAttached Documents: ${sourceList}\nQuestion: ${question.trim()}`;

    let answer = await callGemini(prompt);
    if (!answer) {
      answer = `Based on "${task.title}" (${task.status}, ${task.priority} priority)${
        sources.length ? ` and attached files (${sourceList})` : ''
      }: ${task.description || 'Review the task details and uploaded attachments for specifics.'}`;
    }

    return res.status(200).json({
      answer,
      sources: sources.length > 0 ? sources : ['task-description'],
    });
  } catch (err) {
    next(err);
  }
};
