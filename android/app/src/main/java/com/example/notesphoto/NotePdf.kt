package com.example.notesphoto

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.File
import kotlin.math.max
import kotlin.math.min

/**
 * Makes a note into a PDF, with its text, category, date, follow-up, location and photos,
 * and opens Android's share sheet to send it, for example to a contractor by WhatsApp or mail.
 */
object NotePdf {
    private const val PAGE_W = 595 // A4 in points
    private const val PAGE_H = 842
    private const val MARGIN = 40

    fun share(context: Context, note: Note, media: List<Media>) {
        val file = make(context, note, media)
        val uri = Photos.uriFor(context, file)
        val send = Intent(Intent.ACTION_SEND)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, titleOf(note))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.startActivity(Intent.createChooser(send, "Share the note as a PDF").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun titleOf(note: Note): String =
        note.text.lineSequence().firstOrNull { it.isNotBlank() }?.take(80) ?: note.caption ?: note.category ?: "Note"

    fun make(context: Context, note: Note, media: List<Media>): File {
        val doc = PdfDocument()
        var pageNo = 0
        var page: PdfDocument.Page? = null
        var y = 0f
        val width = PAGE_W - 2 * MARGIN

        fun newPage() {
            page?.let { doc.finishPage(it) }
            page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_W, PAGE_H, ++pageNo).create())
            y = MARGIN.toFloat()
        }

        fun text(s: String, size: Float, bold: Boolean = false, color: Int = Color.BLACK, gapAfter: Float = 6f) {
            val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = size
                this.color = color
                typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
            }
            val layout = StaticLayout.Builder.obtain(s, 0, s.length, paint, width).setAlignment(Layout.Alignment.ALIGN_NORMAL).build()
            // A long text runs over pages, a line at a time.
            var line = 0
            while (line < layout.lineCount) {
                if (y + (layout.getLineBottom(line) - layout.getLineTop(line)) > PAGE_H - MARGIN) newPage()
                val top = layout.getLineTop(line)
                var last = line
                while (last + 1 < layout.lineCount && y + (layout.getLineBottom(last + 1) - top) <= PAGE_H - MARGIN) last++
                val canvas = page!!.canvas
                canvas.save()
                canvas.translate(MARGIN.toFloat(), y - top)
                canvas.clipRect(0, top, width, layout.getLineBottom(last))
                layout.draw(canvas)
                canvas.restore()
                y += layout.getLineBottom(last) - top
                line = last + 1
            }
            y += gapAfter
        }

        fun photo(path: String) {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, bounds)
            if (bounds.outWidth <= 0) return
            var sample = 1
            while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1200) sample *= 2
            val bitmap = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return
            val scale = min(width.toFloat() / bitmap.width, (PAGE_H - 2 * MARGIN) * 0.7f / bitmap.height)
            val w = (bitmap.width * scale).toInt()
            val h = (bitmap.height * scale).toInt()
            if (y + h > PAGE_H - MARGIN) newPage()
            page!!.canvas.drawBitmap(bitmap, null, Rect(MARGIN, y.toInt(), MARGIN + w, y.toInt() + h), Paint(Paint.FILTER_BITMAP_FLAG))
            bitmap.recycle()
            y += h + 12f
        }

        newPage()
        text(titleOf(note), 20f, bold = true, gapAfter = 4f)
        val grey = Color.rgb(90, 90, 90)
        text(listOfNotNull(formatDate(note.createdAt), note.category).joinToString("  ·  "), 11f, color = grey)
        note.dueAt?.let { text((if (note.done) "Follow-up done. Was due " else "Follow up by ") + formatDate(it), 11f, color = grey) }
        if (note.hasLocation) {
            text("Location: ${PhotoPlace.format(note.latitude!!, note.longitude!!)}  ·  https://www.google.com/maps/search/?api=1&query=${note.latitude},${note.longitude}", 11f, color = grey)
        }
        y += 6f
        if (note.text.isNotBlank()) text(note.text, 13f, gapAfter = 12f)
        note.caption?.takeIf { it.isNotBlank() }?.let { text("In the photo: $it", 11f, color = grey) }
        note.photoSeen?.let { text(it, 11f, color = grey) }
        note.photoText?.takeIf { it.isNotBlank() }?.let { text("Text in the photo: ${it.replace(Regex("\\s+"), " ")}", 11f, color = grey) }
        y += 6f
        note.photoPath?.let { photo(it) }
        for (m in media) if (!m.isVideo && m.path != null) photo(m.path)
        val videos = media.count { it.isVideo }
        if (videos > 0) text(if (videos == 1) "1 video is with this note in the app and on the website." else "$videos videos are with this note in the app and on the website.", 11f, color = grey)
        page?.let { doc.finishPage(it) }

        val dir = File(context.cacheDir, "pdfs").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() } // only the newest is kept
        val safe = titleOf(note).replace(Regex("[^A-Za-z0-9 _-]"), "").trim().take(40).ifBlank { "Note" }
        val file = File(dir, "$safe.pdf")
        file.outputStream().use { doc.writeTo(it) }
        doc.close()
        return file
    }
}
