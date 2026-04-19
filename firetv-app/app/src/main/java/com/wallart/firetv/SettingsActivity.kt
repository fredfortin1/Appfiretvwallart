package com.wallart.firetv

import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class SettingsActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        val prefs = getSharedPreferences("wallart", MODE_PRIVATE)
        val input = findViewById<EditText>(R.id.server_input)
        val save = findViewById<Button>(R.id.save_button)

        input.setText(prefs.getString("server", "192.168.1.100:7878"))

        save.setOnClickListener {
            val value = input.text.toString().trim()
            if (value.isEmpty()) {
                Toast.makeText(this, R.string.enter_server, Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            prefs.edit().putString("server", value).apply()
            startActivity(Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            })
            finish()
        }
    }
}
