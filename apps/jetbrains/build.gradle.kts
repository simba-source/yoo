plugins {
    kotlin("jvm") version "2.1.0"
    id("org.jetbrains.intellij.platform") version "2.2.1"
}

group = "dev.yoo"
version = "0.0.1"

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

val platformType = providers.gradleProperty("platformType")
val platformVersion = providers.gradleProperty("platformVersion")

dependencies {
    intellijPlatform {
        create(platformType.get(), platformVersion.get())
    }
}

intellijPlatform {
    pluginConfiguration {
        ideaVersion {
            sinceBuild = providers.gradleProperty("pluginSinceBuild")
            untilBuild = providers.gradleProperty("pluginUntilBuild").map { it.ifBlank { null } }
        }
    }
}

tasks {
    wrapper {
        gradleVersion = "8.10"
    }
}
