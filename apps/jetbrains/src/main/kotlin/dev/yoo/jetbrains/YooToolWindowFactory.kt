package dev.yoo.jetbrains

import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import java.awt.BorderLayout
import java.net.HttpURLConnection
import java.net.URI
import javax.swing.JLabel
import javax.swing.JPanel
import javax.swing.SwingConstants

/**
 * Docks the local Yoo runtime UI in a right-hand tool window — the JetBrains
 * counterpart of the VS Code "Yoo: Call to Agent" column. The runtime speaks
 * HTTP/WebSocket on 127.0.0.1:7420; this plugin only embeds the page and never
 * talks to anything off-loopback.
 */
class YooToolWindowFactory : ToolWindowFactory {

    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val content = ContentFactory.getInstance().createContent(panel(), "Call", false)
        content.isCloseable = false
        toolWindow.contentManager.addContent(content)
    }

    private fun panel(): JPanel {
        val root = JPanel(BorderLayout())
        if (!JBCefApp.isSupported()) {
            root.add(centered("Yoo needs a JetBrains runtime with JCEF (the default boot runtime)."))
            return root
        }
        if (!healthy()) {
            root.add(centered(
                "Yoo runtime is not on http://127.0.0.1:7420. " +
                    "Start it with `pnpm start` from a Yoo checkout, then reopen this window."
            ))
            return root
        }
        val browser = JBCefBrowser(RUNTIME_URL)
        root.add(browser.component, BorderLayout.CENTER)
        return root
    }

    private fun centered(text: String): JLabel =
        JLabel("<html><body style='width:220px;padding:12px'>$text</body></html>", SwingConstants.CENTER)

    private fun healthy(): Boolean = runCatching {
        val connection = URI("$RUNTIME_URL/health").toURL().openConnection() as HttpURLConnection
        connection.connectTimeout = 1500
        connection.readTimeout = 1500
        connection.requestMethod = "GET"
        connection.responseCode == 200
    }.getOrDefault(false)

    companion object {
        const val RUNTIME_URL = "http://127.0.0.1:7420"
    }
}
