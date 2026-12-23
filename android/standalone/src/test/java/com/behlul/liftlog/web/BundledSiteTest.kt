package com.behlul.liftlog.web

import org.junit.Assert.assertEquals
import org.junit.Test

class BundledSiteTest {
    @Test
    fun `every page of the app starts from index html`() {
        assertEquals("index.html", BundledSite.assetFor("/"))
        assertEquals("index.html", BundledSite.assetFor("/workouts/7"))
        assertEquals("index.html", BundledSite.assetFor("/j/K7QXM-2PFD9"))
    }

    @Test
    fun `files are served as they are, with a type the browser runs`() {
        assertEquals("assets/index-2AZZ.js", BundledSite.assetFor("/assets/index-2AZZ.js"))
        assertEquals("text/javascript", BundledSite.mimeType("assets/index-2AZZ.js"))
        assertEquals("font/woff2", BundledSite.mimeType("assets/barlow.woff2"))
        assertEquals("application/octet-stream", BundledSite.mimeType("assets/unknown.xyz"))
    }
}
