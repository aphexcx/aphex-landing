plugins {
    application
    kotlin("jvm") version "2.5.0"
    kotlin("plugin.serialization") version "2.5.0"
}

repositories {
    mavenCentral()
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("org.deepsymmetry:beat-link:8.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("io.ktor:ktor-server-netty:3.6.3")
    implementation("io.ktor:ktor-server-websockets:3.6.3")
    implementation("io.ktor:ktor-server-partial-content:3.6.3")
    implementation("io.ktor:ktor-server-auto-head-response:3.6.3")
    implementation("ch.qos.logback:logback-classic:1.6.10")

    testImplementation(kotlin("test"))
}

application {
    mainClass.set("cx.aphex.bridge.MainKt")
    applicationName = "bridge"
    // beat-link hands its news out on Swing's thread; headless keeps Java out of the Dock and off the screen.
    applicationDefaultJvmArgs = listOf("-Djava.awt.headless=true")
}

tasks.test {
    useJUnitPlatform()
}
